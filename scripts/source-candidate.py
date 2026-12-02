#!/usr/bin/env python3
"""Build/verify an internal source candidate, never a publication approval.

No network calls, no archive extraction, no production deployment.
The checked-in catalogs enumerate public upstream inputs only.
"""
import argparse
import hashlib
import io
import json
import os
import pathlib
import re
import shutil
import tarfile
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
AUDITS = ROOT / "docs/audits"
REGISTRY = AUDITS / "source-provenance-catalogs.json"
STATE = "PARTIAL_SOURCE_CANDIDATE_NOT_PUBLICATION_APPROVAL"
INDEX = "source-candidate.index.json"
CAP = 24 * 1024 * 1024
MAX_BYTES = 2 * 1024**3
HEX = re.compile(r"[0-9a-f]{64}")
COMPONENT = re.compile(r"[A-Za-z0-9_+.-]+")
BUF = 1024 * 1024

def need(condition, message):
    if not condition:
        raise ValueError(message)

def canonical(obj):
    return (json.dumps(obj, ensure_ascii=True, sort_keys=True,
                       separators=(",", ":")) + "\n").encode()

def sha(data):
    return hashlib.sha256(data).hexdigest()

def valid_path(name):
    return isinstance(name, str) and all(
        COMPONENT.fullmatch(p) and p not in (".", "..")
        for p in name.split("/"))

def file_at(root, name):
    need(valid_path(name), "unsafe relative path: " + str(name))
    p = root
    for component in name.split("/"):
        p = p / component
        need(not p.is_symlink(), "symlink rejected: " + name)
    need(p.is_file() and p.resolve().is_relative_to(root), "missing file: " + name)
    return p

def hash_file(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()

def checked_file(root, row, size_key="bytes"):
    p = file_at(root, row["path"])
    need(type(row[size_key]) is int and 0 <= row[size_key] <= MAX_BYTES,
         "invalid byte length")
    need(HEX.fullmatch(row["sha256"]) is not None, "invalid SHA-256")
    need(p.stat().st_size == row[size_key], "size mismatch: " + row["path"])
    need(hash_file(p) == row["sha256"], "digest mismatch: " + row["path"])
    if row.get("expected"):
        algo = row["algorithm"]
        need(algo in ("sha256", "sha512"), "unsupported upstream digest")
        with p.open("rb") as s:
            need(hashlib.file_digest(s, algo).hexdigest() == row["expected"],
                 "upstream digest mismatch: " + row["path"])
    return p

def read_registry():
    registry = json.loads(REGISTRY.read_bytes())
    need(registry["format"] == 1, "unexpected catalog registry format")
    return registry

def select_catalogs(release, registry=None):
    if registry is None:
        registry = read_registry()
    names = registry["releases"].get(release)
    need(isinstance(names, list) and names, "kernel not covered by audit")
    need(all(valid_path(name) and "/" not in name for name in names),
         "invalid catalog name")
    need(len(names) == len(set(names)), "duplicate catalog")
    return tuple(file_at(AUDITS.resolve(), name) for name in names)

def read_catalogs(paths):
    rows, evidence = {}, {}
    need(bool(paths), "missing source catalogs")
    for i, path in enumerate(paths):
        b = path.read_bytes()
        m = json.loads(b)
        need(m["format"] == 1 and m["state"] == STATE, "unexpected catalog state")
        need(valid_path(path.name) and path.name not in evidence, "duplicate catalog")
        if i == 0:
            need("unkernel" in m and "base_catalog" not in m, "invalid primary catalog")
        else:
            need(m.get("base_catalog") == paths[0].name and "unkernel" not in m,
                 "supplemental catalog not bound to primary")
        evidence[path.name] = b
        for row in m["inputs"]:
            name = row["path"]
            need(valid_path(name) and name not in rows, "invalid/duplicate source path")
            rows[name] = row
    need(0 < len(rows) <= 10000 and sum(x["bytes"] for x in rows.values()) <= MAX_BYTES,
         "source inventory exceeds bound")
    return rows, evidence

def verify_runtime(dist, inventory):
    inv_bytes = inventory.read_bytes()
    inv = json.loads(inv_bytes)
    need(inv["format"] == 1 and inv["build_mode"] == "reference", "not reference build")
    rows = {}
    for row in inv["files"]:
        name = row["path"]
        need(valid_path(name) and name not in rows, "invalid/duplicate runtime file")
        checked_file(dist, row, "size")
        rows[name] = row
    need(len(rows) == inv["file_count"] and
         sum(r["size"] for r in rows.values()) == inv["total_bytes"], "runtime totals mismatch")
    actual = set()
    for p in dist.rglob("*"):
        need(not p.is_symlink(), "runtime symlink")
        if p.is_file():
            actual.add(p.relative_to(dist).as_posix())
    need(actual == set(rows), "runtime inventory not complete")
    manifest = file_at(dist, "offline-manifest.json").read_bytes()
    release = sha(manifest)
    m = json.loads(manifest)
    need(m["format"] == 1 and m["release"] == inv["release"] and
         m["build_mode"] == "reference", "offline manifest mismatch")
    browser = {}
    for row in m["files"]:
        need(row["path"] not in browser, "duplicate manifest path")
        browser[row["path"]] = row
    expected = {p:r for p,r in rows.items()
                if p not in ("_headers", "offline-manifest.json", "offline-sw.js")}
    need(browser == expected, "offline manifest does not match runtime inventory")
    worker = file_at(dist, "offline-sw.js").read_bytes()
    need(("const ID='"+release+"'").encode() in worker, "worker release mismatch")
    need("THIRD-PARTY-BROWSER.md" in browser, "browser notices missing")
    # Do not rely on the outer inventories to label a negative-control
    # fixture as reference or claim a different upstream runtime/toolchain.
    fixture_manifest = json.loads(file_at(dist, "runtime-assets/manifest.json").read_bytes())
    need(fixture_manifest.get("build_mode") == "reference", "not reference fixture")
    need(fixture_manifest.get("experiment") == "go-errgroup-cancellation" and
         fixture_manifest.get("revision") == "v1" and
         fixture_manifest.get("arch") == "linux/arm64" and
         fixture_manifest.get("go") == "go1.27.4", "fixture build identity mismatch")
    need(fixture_manifest.get("unkernel") == inv["release"] and
         fixture_manifest.get("kernel_sha256") == rows["vendor/unkernel/unkernel.wasm"]["sha256"] and
         fixture_manifest.get("artifact_sha256") == rows["runtime-assets/fixture.test"]["sha256"],
         "fixture manifest binding mismatch")
    return {
        "release_id": release, "runtime_inventory_sha256": sha(inv_bytes),
        "worker_sha256": sha(worker), "unkernel_release": inv["release"],
        "kernel_sha256": rows["vendor/unkernel/unkernel.wasm"]["sha256"],
        "go_manifest_sha256": rows["go-lab/manifest.json"]["sha256"],
        "fixture_sha256": rows["runtime-assets/fixture.test"]["sha256"],
        "browser_notices_sha256": rows["THIRD-PARTY-BROWSER.md"]["sha256"],
    }, {"runtime-inventory.json": inv_bytes, "offline-manifest.json": manifest}

class ChunkWriter:
    def __init__(self, directory, cap):
        need(type(cap) is int and 0 < cap <= CAP, "invalid part size")
        self.dir, self.cap = directory, cap
        self.parts, self.total, self.digest = [], 0, hashlib.sha256()
        self.stream = None
        self.n, self.part_hash = 0, None

    def write(self, data):
        view = memoryview(data)
        length = len(view)
        need(self.total + length <= MAX_BYTES + 32 * 1024**2, "archive too large")
        self.total += length
        self.digest.update(view)
        while view:
            if self.stream is None:
                name = f"source-part-{len(self.parts):05d}.bin"
                self.stream = (self.dir / name).open("xb")
                self.n, self.part_hash = 0, hashlib.sha256()
            count = min(len(view), self.cap - self.n)
            chunk = view[:count]
            self.stream.write(chunk); self.part_hash.update(chunk)
            self.n += count
            view = view[count:]
            if self.n == self.cap:
                self.finish_part()
        return length

    def finish_part(self):
        if self.stream is not None:
            name = pathlib.Path(self.stream.name).name
            self.stream.close()
            self.parts.append({"path":name,"bytes":self.n,"sha256":self.part_hash.hexdigest()})
            self.stream = None

    def flush(self):
        if self.stream:
            self.stream.flush()

    def close(self):
        self.finish_part()

def tar_info(name, size):
    i = tarfile.TarInfo(name)
    i.size, i.mode, i.mtime, i.uid, i.gid = size, 0o644, 0, 0, 0
    i.uname = i.gname = ""
    return i

class CheckedReader:
    def __init__(self, stream):
        self.stream, self.digest = stream, hashlib.sha256()
    def read(self, n):
        b = self.stream.read(n)
        self.digest.update(b)
        return b

def separate(out, *roots):
    for root in roots:
        need(not out.is_relative_to(root) and not root.is_relative_to(out),
             "output must be outside source/runtime/web trees")
    need(not out.exists() and not out.is_symlink(), "output already exists")
    need(out.parent.is_dir(), "output parent missing")

def build(source, dist, inventory, out, cap=CAP):
    source, dist, inventory, out = (pathlib.Path(x).resolve()
                                    for x in (source, dist, inventory, out))
    separate(out, source, dist, (ROOT / "web").resolve())
    binding, runtime = verify_runtime(dist, inventory)
    # The checked-in registry is the only catalog authority, including
    # for callers importing this function. Do not accept catalog overrides.
    registry = read_registry()
    catalogs = select_catalogs(binding["unkernel_release"], registry)
    rows, evidence = read_catalogs(catalogs)
    # Bind to the audited upstream kernel and release, not merely a plausible manifest.
    upstream = json.loads(evidence[catalogs[0].name])["unkernel"]
    need(binding["unkernel_release"] == upstream["tag"] and
         binding["kernel_sha256"] == upstream["kernel_sha256"], "kernel not covered by audit")
    # Every release must bind all distributed objects. The separately
    # reverified legacy inventory lives in the registry so its original
    # catalog and deterministic archive bytes do not need to change.
    audited = upstream.get("vendor_files")
    if audited is None:
        historical = registry.get("historical_vendor_inventories", {}).get(upstream["tag"])
        need(isinstance(historical, dict) and
             historical["package_sha256"] == upstream["package_sha256"] and
             historical["kernel_sha256"] == upstream["kernel_sha256"],
             "missing or mismatched historical vendor inventory")
        audited = historical["vendor_files"]
    need(isinstance(audited, dict) and bool(audited) and
         upstream.get("vendor_files_compared") == len(audited), "invalid audited vendor inventory")
    actual = {
        r["path"].removeprefix("vendor/unkernel/"): {"bytes": r["size"], "sha256": r["sha256"]}
        for r in json.loads(runtime["runtime-inventory.json"])["files"]
        if r["path"].startswith("vendor/unkernel/")
    }
    need(actual == audited, "vendor files not covered by audit")
    for row in rows.values():
        checked_file(source, row)
    staging = pathlib.Path(tempfile.mkdtemp(prefix=".source-candidate-", dir=out.parent))
    writer = ChunkWriter(staging, cap)
    try:
        with tarfile.open(fileobj=writer, mode="w|", format=tarfile.PAX_FORMAT) as tar:
            meta = {
                "README.txt": b"INTERNAL PARTIAL SOURCE CANDIDATE. NOT COMPLETE CORRESPONDING SOURCE OR PUBLICATION APPROVAL.\n",
                "runtime-binding.json": canonical(binding),
                **runtime, **evidence,
            }
            for name, data in sorted(meta.items()):
                tar.addfile(tar_info("evidence/"+name, len(data)), io.BytesIO(data))
            for name, row in sorted(rows.items()):
                p = file_at(source, name)
                with p.open("rb") as f:
                    reader = CheckedReader(f)
                    tar.addfile(tar_info("sources/"+name, row["bytes"]), reader)
                    need(reader.digest.hexdigest() == row["sha256"],
                         "source changed during archive: "+name)
        writer.close()
        index = {"format":1,"state":STATE,"runtime":binding,"archive":"tar",
                 "archive_bytes":writer.total,"archive_sha256":writer.digest.hexdigest(),
                 "part_size":cap,"source_inputs":len(rows),"parts":writer.parts,
                 "catalog_sha256":{k:sha(v) for k,v in sorted(evidence.items())}}
        data = canonical(index)
        (staging / INDEX).write_bytes(data)
        verify(staging, sha(data), binding["release_id"])
        need(not out.exists(), "output appeared during build")
        staging.rename(out)
        return {"index_sha256":sha(data), **index}
    finally:
        writer.close()
        if staging.exists():
            shutil.rmtree(staging)

def verify(directory, expected_index, expected_release, archive_out=None):
    directory = pathlib.Path(directory).resolve()
    need(HEX.fullmatch(expected_index) and HEX.fullmatch(expected_release),
         "expected trusted digests required")
    ip = file_at(directory, INDEX)
    need(ip.stat().st_size <= 256 * 1024, "index exceeds bound")
    data = ip.read_bytes()
    need(sha(data) == expected_index, "index digest mismatch")
    m = json.loads(data)
    need(m["format"] == 1 and m["state"] == STATE and m["archive"] == "tar",
         "unexpected index state")
    need(m["runtime"]["release_id"] == expected_release, "wrong runtime release")
    parts, cap = m["parts"], m["part_size"]
    need(type(cap) is int and 0 < cap <= CAP and 0 < len(parts) <= 4096, "invalid part bounds")
    need(type(m["archive_bytes"]) is int and 0 < m["archive_bytes"] <= MAX_BYTES+32*1024**2,
         "archive bounds")
    need(HEX.fullmatch(m["archive_sha256"]), "invalid archive digest")
    names = {INDEX}
    total = 0
    for i, row in enumerate(parts):
        name = f"source-part-{i:05d}.bin"
        need(row["path"] == name and type(row["bytes"]) is int and
             0 < row["bytes"] <= cap and (i == len(parts)-1 or row["bytes"] == cap),
             "invalid ordered part")
        need(HEX.fullmatch(row["sha256"]), "invalid part digest")
        names.add(name); total += row["bytes"]
    need(total == m["archive_bytes"], "archive size mismatch")
    need({p.name for p in directory.iterdir()} == names, "missing or extra parts")
    out = pathlib.Path(archive_out).resolve() if archive_out else None
    temp, stream = None, None
    if out:
        separate(out, directory, (ROOT / "web").resolve())
        fd, name = tempfile.mkstemp(prefix=".source-reassemble-", dir=out.parent)
        temp = pathlib.Path(name)
        stream = os.fdopen(fd, "wb")
    digest = hashlib.sha256()
    try:
        for row in parts:
            p = file_at(directory, row["path"])
            d, n = hashlib.sha256(), 0
            with p.open("rb") as f:
                while b := f.read(BUF):
                    n += len(b)
                    need(n <= row["bytes"], "oversize part")
                    digest.update(b); d.update(b)
                    if stream: stream.write(b)
            need(n == row["bytes"] and d.hexdigest() == row["sha256"],
                 "part digest/size mismatch: "+row["path"])
        need(digest.hexdigest() == m["archive_sha256"], "archive digest mismatch")
        if stream:
            stream.close()
            need(not out.exists(), "archive output already exists")
            temp.rename(out)
        return {"status":"CANDIDATE_INTEGRITY_VERIFIED_NOT_PUBLICATION_APPROVAL",
                "index_sha256":expected_index,"release_id":expected_release,
                "archive_sha256":m["archive_sha256"],"parts":len(parts),"bytes":total}
    finally:
        if stream and not stream.closed: stream.close()
        if temp and temp.exists(): temp.unlink()

def main():
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="command",required=True)
    b = sub.add_parser("build")
    for arg in ("source-root","runtime-dist","runtime-inventory","output"):
        b.add_argument("--"+arg,required=True)
    v = sub.add_parser("verify")
    for arg in ("directory","index-sha256","release-id"):
        v.add_argument("--"+arg,required=True)
    v.add_argument("--archive-out")
    a = p.parse_args()
    if a.command == "build":
        result = build(a.source_root,a.runtime_dist,a.runtime_inventory,a.output)
    else:
        result = verify(a.directory,a.index_sha256,a.release_id,a.archive_out)
    print(json.dumps(result,sort_keys=True))

if __name__ == "__main__":
    main()
