#!/usr/bin/env python3
"""G3 developer-only deterministic bundle stage. Never registers or executes a Guest."""
import argparse
import base64
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import tarfile
import tempfile
import zipfile

import module_graph as graph

ROOT = Path(__file__).resolve().parents[2]
LOCK = ROOT / "runner/platform-environment.lock.json"
GO_SHA = "3392582988a273a87ab5043ee1b2c9c17a2c3c00580bf9326c47a2e0aaaeac92"
GO_BYTES = 67129258
MAX_CHUNK = 8 * 1024**2
MAX_COMPRESSED = 96 * 1024**2
MAX_EXPANDED = 256 * 1024**2
require, sha = graph.require, graph.sha


def encoded(obj):
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode("ascii")


def record(path, raw, role):
    graph.path_ok(path)
    require(isinstance(raw, bytes) and len(raw) <= graph.MAX_FILE, "bundle member byte limit")
    return dict(path=path, bytes=len(raw), sha256=sha(raw), role=role)


def add(files, records, path, raw, role):
    require(path not in files, "duplicate bundle member: " + path)
    records[path] = record(path, raw, role)
    files[path] = raw


def read_target_tools(archive):
    # Verify a single private snapshot of the exact official distribution
    # before reading any member; do not unpack or run target executables.
    path = Path(archive)
    st = path.lstat()
    require(stat.S_ISREG(st.st_mode) and st.st_size == GO_BYTES, "target Go archive size/type mismatch")
    raw = path.read_bytes()
    require(len(raw) == GO_BYTES and sha(raw) == GO_SHA, "target Go archive digest mismatch")
    selected = {"go/VERSION": "version", "go/pkg/tool/linux_arm64/compile": "tool/compile",
                "go/pkg/tool/linux_arm64/link": "tool/link"}
    result = {}
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:gz") as t:
        for m in t:
            if m.name not in selected:
                continue
            key = selected[m.name]
            require(key not in result and m.isfile() and 0 < m.size <= graph.MAX_FILE,
                    "invalid target tool member")
            b = t.extractfile(m).read()
            require(len(b) == m.size, "target tool member length")
            result[key] = b
    require(set(result) == set(selected.values()), "missing target tool")
    require(result.pop("version").splitlines()[0] == b"go1.27.4", "target Go VERSION mismatch")
    for path, data in result.items():
        require(len(data) >= 20 and data[:6] == b"\x7fELF\x02\x01"
                and int.from_bytes(data[18:20], "little") == 183, "not AArch64 ELF: " + path)
    return result


def build_edit_checker():
    """Build the fixed trusted parser, not an experiment executable."""
    source = graph.read_file(ROOT / "runner/builder/editcheck/main.go")
    env = {**os.environ, **graph.ENV, "GO111MODULE": "off", "GOCACHEPROG": ""}
    env.pop("GOROOT", None)
    with tempfile.TemporaryDirectory(prefix="forgelab-editcheck-") as td:
        root = Path(td)
        (root / "main.go").write_bytes(source)
        require(graph.run(root, env, "go", "env", "GOVERSION").strip() == b"go1.27.4",
                "edit checker toolchain mismatch")
        graph.run(root, env, "go", "build", "-trimpath", "-buildvcs=false",
                  "-ldflags=-buildid=", "-o", "editcheck", "main.go")
        raw = graph.read_file(root / "editcheck")
    require(len(raw) >= 20 and raw[:6] == b"\x7fELF\x02\x01"
            and int.from_bytes(raw[18:20], "little") == 183, "edit checker target mismatch")
    return raw, source


def hash1(files):
    # Go dirhash.Hash1: sorted names, per-file hex digest + two spaces +
    # filename + LF, then base64 SHA-256. Do not use ZIP metadata for h1.
    lines = "".join(sha(raw) + "  " + name + "\n" for name, raw in sorted(files.items()))
    return "h1:" + base64.b64encode(hashlib.sha256(lines.encode("utf-8")).digest()).decode("ascii")


def go_sums(raw):
    rows = {}
    for line in raw.decode("utf-8").splitlines():
        parts = line.split()
        require(len(parts) == 3 and parts[2].startswith("h1:"), "invalid go.sum record")
        key = tuple(parts[:2])
        require(key not in rows, "duplicate go.sum record")
        rows[key] = parts[2]
    return rows


def module_zip(raw, module, version):
    prefix = module + "@" + version + "/"
    files, folded = {}, set()
    total = 0
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        for item in z.infolist():
            require(item.filename.startswith(prefix) and not item.is_dir(),
                    "unexpected dependency ZIP entry")
            name = graph.path_ok(item.filename[len(prefix):])
            require(name.lower() not in folded, "dependency ZIP case/duplicate conflict")
            folded.add(name.lower())
            mode = item.external_attr >> 16
            require(stat.S_IFMT(mode) in (0, stat.S_IFREG) and not item.flag_bits & 1,
                    "nonregular or encrypted dependency member")
            require(item.file_size <= graph.MAX_FILE and total + item.file_size <= MAX_EXPANDED
                    and len(files) < 4096, "dependency ZIP budget")
            data = z.read(item)
            require(len(data) == item.file_size, "dependency member length")
            files[name] = data
            total += len(data)
    require("go.mod" in files and files["go.mod"].splitlines()[0] == ("module " + module).encode(),
            "dependency go.mod identity mismatch")
    return files, hash1({prefix + p: b for p, b in files.items()}), hash1({"go.mod": files["go.mod"]})


def dependency_records(graph_result, reviewed_data, dependency_sources, files, records):
    wanted = {(a["module_path"], a["version"]) for a in graph_result["archives"]
              if a["kind"] == "module"}
    require(set(dependency_sources) == wanted, "missing/extra reviewed dependency source")
    vendor = {r["path"]: reviewed_data[r["path"]] for r in graph_result["reviewed_inputs"]
              if r["role"] == "vendor"}
    covered = set()
    modules = []
    if not wanted:
        require(not vendor, "vendor inputs without fixed dependencies")
        return []
    sums = go_sums(reviewed_data["go.sum"])
    require("vendor/modules.txt" in vendor, "missing fixed vendor module list")
    # Bind the vendor module index separately; it is an original input but
    # is not an upstream ZIP member or an active Guest compile input.
    add(files, records, "provenance/vendor-modules.txt", vendor["vendor/modules.txt"], "provenance")
    covered.add("vendor/modules.txt")
    for module, version in sorted(wanted):
        src = dependency_sources[(module, version)]
        require(set(src) == {"path", "sha256"}, "invalid reviewed dependency source fields")
        raw = graph.read_file(Path(src["path"]))
        require(sha(raw) == src["sha256"], "dependency ZIP digest mismatch")
        source, sum1, modsum = module_zip(raw, module, version)
        require(sums.get((module, version)) == sum1 and sums.get((module, version + "/go.mod")) == modsum,
                "dependency go.sum mismatch")
        prefix = "vendor/" + module + "/"
        matching = {p for p in vendor if p.startswith(prefix)}
        require(matching and not matching & covered, "ambiguous/missing vendor module closure")
        for p in matching:
            require(p[len(prefix):] in source and vendor[p] == source[p[len(prefix):]],
                    "vendor/upstream source mismatch: " + p)
        covered.update(matching)
        name = graph.digest_text(module + "@" + version)
        zip_path = "provenance/" + name + ".zip"
        provenance_path = "provenance/" + name + ".json"
        add(files, records, zip_path, raw, "provenance")
        meta = dict(module_path=module, version=version, source_file=zip_path,
                    source_sha256=sha(raw), go_mod_sha256=sha(source["go.mod"]),
                    go_sum=sum1, go_mod_sum=modsum,
                    vendor_files=[dict(path=p, bytes=len(vendor[p]), sha256=sha(vendor[p]))
                                  for p in sorted(matching)])
        add(files, records, provenance_path, encoded(meta), "provenance")
        modules.append({k: meta[k] for k in ("module_path", "version", "go_mod_sha256", "source_sha256")}
                       | {"provenance_file": provenance_path})
    require(covered == set(vendor), "unbound vendor file")
    return modules


def pack(files, records, directory):
    require(set(files) == set(records) and 0 < len(files) <= 4096, "bundle file set/count")
    total = sum(len(b) for b in files.values())
    require(total <= MAX_EXPANDED, "bundle expanded byte limit")
    spellings = {}
    for path, raw in sorted(files.items()):
        row = records[path]
        require(row == record(path, raw, row["role"]), "bundle file record mismatch")
        parts = path.split("/")
        for i in range(1, len(parts) + 1):
            prefix = "/".join(parts[:i])
            key = prefix.lower()
            is_dir = i < len(parts)
            require(key not in spellings or spellings[key] == (prefix, True) and is_dir,
                    "bundle case/file-directory collision")
            spellings[key] = (prefix, is_dir)
    archive_path = directory / "artifact.tmp"
    with archive_path.open("xb") as stream:
        with gzip.GzipFile(filename="", mode="wb", fileobj=stream, compresslevel=9, mtime=0) as gz:
            with tarfile.open(fileobj=gz, mode="w|", format=tarfile.USTAR_FORMAT) as t:
                for path, raw in sorted(files.items()):
                    h = tarfile.TarInfo(path)
                    h.size, h.mode, h.mtime, h.uid, h.gid = len(raw), (0o755 if records[path]["role"] == "tool" else 0o644), 0, 0, 0
                    t.addfile(h, io.BytesIO(raw))
    size = archive_path.stat().st_size
    require(0 < size <= MAX_COMPRESSED, "compressed bundle budget")
    chunks, digest = [], hashlib.sha256()
    with archive_path.open("rb") as stream:
        while raw := stream.read(MAX_CHUNK):
            index = len(chunks)
            require(index < 12, "chunk count limit")
            (directory / f"part-{index:02d}.bin").write_bytes(raw)
            chunks.append(dict(index=index, bytes=len(raw), sha256=sha(raw)))
            digest.update(raw)
    archive_path.unlink()
    return dict(bytes=size, sha256=digest.hexdigest(), chunks=chunks)


def build_candidate(module_root, inventory, identity, origin_evidence, target_go, dependencies, output, *, node="node"):
    """Caller supplies reviewed identity/evidence; not a source-discovery or release-authority API."""
    require(set(identity) == {"experiment", "revision", "source", "origin_evidence_sha256",
                             "editable_files", "timeout_ms"}, "invalid reviewed build identity")
    source = identity["source"]
    require(set(source) == {"repository", "stage_tag", "commit", "tree"}
            and all(re.fullmatch(r"[0-9a-f]{40}", source[k]) for k in ("commit", "tree")),
            "invalid fixed source identity")
    require(sha(origin_evidence) == identity["origin_evidence_sha256"], "origin evidence mismatch")
    require(type(identity["timeout_ms"]) is int and 1000 <= identity["timeout_ms"] <= 120000,
            "invalid timeout budget")
    lock = json.loads(LOCK.read_bytes())["runtime"]
    require(lock["engine"] == "unkernel" and lock["go_version"] == "go1.27.4"
            and lock["target"] == "linux/arm64" and lock["go_distribution_sha256"] == GO_SHA
            and lock["expanded_bytes_max"] == MAX_EXPANDED and lock["compressed_bytes_max"] == MAX_COMPRESSED
            and lock["chunk_bytes_max"] == MAX_CHUNK and lock["chunk_count_max"] == 12,
            "frozen environment mismatch")
    root = Path(module_root).resolve(strict=True)
    dest = Path(output).absolute()
    require(not dest.exists() and not dest.is_symlink(), "candidate output exists")
    dest = dest.parent.resolve(strict=True) / dest.name
    require(root != dest and root not in dest.parents and ROOT != dest and ROOT not in dest.parents,
            "candidate output must be outside input and repository")
    reviewed_records, reviewed_data = graph.read_inventory(root, inventory)
    payloads = {}
    g = graph.generate(root, inventory, payloads=payloads)
    require(graph.read_inventory(root, inventory)[1] == reviewed_data, "reviewed source drift")
    rows = graph.unique_map(g["source_records"] + g["archive_records"] + g["recipe_records"], "path")
    for path, raw in read_target_tools(target_go).items():
        add(payloads, rows, path, raw, "tool")
    # Editable runtime candidates must bind the trusted Go parser in their
    # own Manifest. This is a new candidate identity; historical G3 records
    # are not rewritten or silently substituted.
    if identity["editable_files"]:
        checker, checker_source = build_edit_checker()
        add(payloads, rows, "tool/editcheck", checker, "tool")
        add(payloads, rows, "provenance/editcheck.go", checker_source, "provenance")
        add(payloads, rows, "provenance/editcheck.json", encoded({
            "format": "forgelab-editcheck-v1", "source_file": "provenance/editcheck.go",
            "source_sha256": sha(checker_source), "tool_file": "tool/editcheck",
            "tool_sha256": sha(checker), "go": "go1.27.4", "target": "linux/arm64",
            "goarm64": "v8.0", "cgo_enabled": False,
            "flags": ["-trimpath", "-buildvcs=false", "-ldflags=-buildid="],
        }), "provenance")
    modules = dependency_records(g, reviewed_data, dependencies, payloads, rows)
    add(payloads, rows, "provenance/origin.json", origin_evidence, "provenance")
    provenance = dict(format="forgelab-g3-reviewed-input-v1", source=source,
                      origin_file="provenance/origin.json", origin_sha256=sha(origin_evidence),
                      reviewed_inputs=g["reviewed_inputs"], target=g["target"],
                      module_path=g["module_path"], language=g["language"],
                      base_module_sha256=g["base_module_sha256"],
                      archive_records=g["archive_records"], recipe_records=g["recipe_records"],
                      graph_sha256=sha(encoded(g)), release_authorized=False)
    add(payloads, rows, "provenance/source.json", encoded(provenance), "provenance")
    with tempfile.TemporaryDirectory(prefix=".forgelab-g3-bundle-", dir=dest.parent) as tmp:
        staged = Path(tmp) / "candidate"
        staged.mkdir()
        artifact = pack(payloads, rows, staged)
        manifest = dict(schema_version=2, canonicalization="FL-CJSON-1",
                        experiment=identity["experiment"], revision=identity["revision"],
                        module_path=g["module_path"], editable_files=sorted(identity["editable_files"]),
                        source={**source, "provenance_file": "provenance/source.json"},
                        toolchain=dict(version="go1.27.4", language=g["language"], target="linux/arm64",
                                       goarm64="v8.0", cgo_enabled=False, distribution_sha256=GO_SHA,
                                       compiler_file="tool/compile", linker_file="tool/link"),
                        unkernel=dict(release=lock["unkernel_release"], kernel_sha256=lock["kernel_sha256"],
                                      distribution_sha256=lock["unkernel_distribution_sha256"]),
                        artifact=artifact, files=[rows[k] for k in sorted(rows)], modules=modules,
                        archives=g["archives"], packages=g["packages"], compile_units=g["compile_units"],
                        test_targets=g["test_targets"],
                        limits=dict(memory_mib=768, cpus=1, timeout_ms=identity["timeout_ms"],
                                    output_bytes=65536, expanded_bytes=MAX_EXPANDED))
        raw = encoded(manifest)
        require(len(raw) <= 262144, "Manifest byte limit")
        binding = {k: manifest[k] for k in ("experiment", "revision", "module_path",
                                           "source", "limits", "editable_files")}
        binding.update(manifest_sha256=sha(raw),
                       units=sorted(u["id"] for u in manifest["compile_units"]),
                       packages=sorted(p["import_path"] for p in manifest["packages"]),
                       targets=sorted(t["package"] for t in manifest["test_targets"]),
                       checks=sorted(t["package"] + "::" + n for t in manifest["test_targets"] for n in t["checks"]))
        (staged / "manifest.json").write_bytes(raw)
        (staged / "registry.json").write_bytes(encoded(binding))
        # Use the existing G1 byte/graph/recipe boundary, not a second
        # Manifest validator. This remains a private candidate binding.
        proc = subprocess.run([str(node), str(ROOT / "runner/builder/verify_bundle.mjs"), str(staged)],
                              capture_output=True, text=True, timeout=180)
        require(proc.returncode == 0, "G1 candidate verification failed: " + proc.stderr[-2000:])
        verified = json.loads(proc.stdout)
        require(verified["manifest_sha256"] == binding["manifest_sha256"]
                and verified["artifact_sha256"] == artifact["sha256"]
                and verified["base_module_sha256"] == g["base_module_sha256"]
                and verified["order"] == g["compile_order"]
                and verified["expanded_bytes"] == sum(r["bytes"] for r in rows.values())
                and verified["files"] == len(rows), "G1 verification identity mismatch")
        evidence = dict(format="forgelab-g3-private-candidate-v1", status="G1_BYTES_VERIFIED",
                        **verified, compressed_bytes=artifact["bytes"], chunks=len(artifact["chunks"]),
                        manifest_bytes=len(raw), packages=len(g["packages"]), units=len(g["compile_units"]),
                        targets=len(g["test_targets"]), checks=len(binding["checks"]),
                        registration="NOT_RUN", guest_acceptance="NOT_RUN", publication="NOT_AUTHORIZED")
        (staged / "verification.json").write_bytes(encoded(evidence))
        require(not dest.exists() and not dest.is_symlink(), "candidate destination changed")
        staged.rename(dest)
        return evidence


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("module", type=Path)
    p.add_argument("reviewed_inventory", type=Path)
    p.add_argument("reviewed_identity", type=Path)
    p.add_argument("origin_evidence", type=Path)
    p.add_argument("target_go", type=Path)
    p.add_argument("output", type=Path)
    p.add_argument("--dependency-sources", type=Path, help="reviewed JSON array with module_path, version, path, sha256")
    p.add_argument("--node", default="node")
    a = p.parse_args()
    try:
        dependencies = {}
        if a.dependency_sources:
            for row in json.loads(a.dependency_sources.read_bytes()):
                require(set(row) == {"module_path", "version", "path", "sha256"}, "invalid dependency source row")
                key = (row["module_path"], row["version"])
                require(key not in dependencies, "duplicate dependency source")
                dependencies[key] = {k: row[k] for k in ("path", "sha256")}
        result = build_candidate(a.module, json.loads(a.reviewed_inventory.read_bytes()),
                                 json.loads(a.reviewed_identity.read_bytes()), a.origin_evidence.read_bytes(),
                                 a.target_go, dependencies, a.output, node=a.node)
        print(json.dumps(result, sort_keys=True))
    except (OSError, KeyError, TypeError, ValueError, subprocess.TimeoutExpired,
            tarfile.TarError, zipfile.BadZipFile) as exc:
        print("G3 BUNDLE BLOCKED: " + str(exc), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
