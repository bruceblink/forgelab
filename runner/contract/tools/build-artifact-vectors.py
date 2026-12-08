#!/usr/bin/env python3
"""Construct a NEW fixed artifact corpus independently of the JS validator.
Run only for review into a new output file, never during test execution."""
import base64
import copy
import gzip
import hashlib
import io
import json
from pathlib import Path
import sys
import tarfile

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / "vectors/g1-candidate-20261207"
BLOCK = 512


def sha(b):
    return hashlib.sha256(b).hexdigest()


def canon(x):
    return json.dumps(x, sort_keys=True, ensure_ascii=True, separators=(",", ":")).encode("ascii")


def header(name, size, kind=tarfile.REGTYPE, **attrs):
    t = tarfile.TarInfo(name)
    t.size, t.type, t.mode, t.uid, t.gid, t.mtime = size, kind, 0o644, 0, 0, 0
    for k, v in attrs.items():
        setattr(t, k, v)
    return t.tobuf(format=tarfile.USTAR_FORMAT, encoding="ascii", errors="strict")


def record(name, data=b"", kind=tarfile.REGTYPE, **attrs):
    return header(name, len(data), kind, **attrs) + data + bytes(-len(data) % BLOCK)


def checksum(h):
    h = bytearray(h)
    h[148:156] = b"        "
    h[148:156] = ("%06o" % sum(h)).encode() + b"\0 "
    return bytes(h)


def archive(records, end=2):
    return b"".join(records) + bytes(end * BLOCK)


def main(dest):
    m0 = json.loads((BASE / "manifest.json").read_bytes())
    b0 = json.loads((BASE / "bundle.json").read_bytes())
    chunks0 = [base64.b64decode(x) for x in b0["chunks"]]
    gz0 = b"".join(chunks0)
    assert sha(gz0) == m0["artifact"]["sha256"]
    tar0 = gzip.decompress(gz0)
    records, payloads = {}, {}
    with tarfile.open(fileobj=io.BytesIO(tar0), mode="r:") as tar:
        for member in tar:
            assert member.isfile()
            payloads[member.name] = tar.extractfile(member).read()
            end = member.offset_data + ((member.size + BLOCK - 1) // BLOCK) * BLOCK
            records[member.name] = tar0[member.offset:end]
    assert set(records) == {f["path"] for f in m0["files"]}
    src = "src/app/app.go"
    dep = next(f["path"] for f in m0["files"] if f["role"] == "archive")
    recipe = m0["compile_units"][0]["importcfg"]
    cases = []

    def add(name, expect, gz=None, *, tar=None, mode="normal", extra=(), replace=(), wrong_digest=False):
        m = copy.deepcopy(m0)
        if tar is not None:
            assert gz is None
            gz = gzip.compress(tar, compresslevel=9, mtime=0)
        if gz is None:
            gz, chunks, ref = gz0, chunks0, "base"
        else:
            half = max(1, len(gz) // 2)
            chunks, ref = [gz[:half], gz[half:]], "inline"
        artifact = dict(bytes=len(gz), sha256="0"*64 if wrong_digest else sha(gz),
                        chunks=[dict(index=i, bytes=len(b), sha256=sha(b)) for i, b in enumerate(chunks)])
        m["artifact"] = artifact
        modifications = {f["path"]: f for f in replace}
        m["files"] = [modifications.get(f["path"], f) for f in m["files"]] + list(extra)
        m["files"].sort(key=lambda f: f["path"])
        row = dict(id="A%02d" % (len(cases)+1), name=name, expected=expect, mode=mode,
                   bundle=ref, artifact=artifact, manifest_sha256=sha(canon(m)))
        if ref == "inline":
            row["chunks_base64"] = [base64.b64encode(b).decode("ascii") for b in chunks]
        if extra:
            row["extra_files"] = list(extra)
        if replace:
            row["replace_files"] = list(replace)
        if expect == "PASS":
            row["expanded_bytes"] = sum(f["bytes"] for f in m["files"])
            row["tar_bytes"] = len(gzip.decompress(gz))
            row["base_module_sha256"] = sha(canon({"module_path":m["module_path"],"files":[
                {k:f[k] for k in ("path","bytes","sha256")} for f in m["files"] if f["role"] in ("source","fixture")]}))
        cases.append(row)

    def changed(name, rec):
        return archive(rec if k == name else v for k, v in records.items())

    def head_change(name, start, end, data, repair=True):
        rec = records[name]
        h = bytearray(rec[:BLOCK])
        assert end-start == len(data)
        h[start:end] = data
        return changed(name, (checksum(h) if repair else bytes(h)) + rec[BLOCK:])

    add("original fixed synthetic bundle", "PASS")
    add("indexed chunks may arrive reversed", "PASS", mode="reverse")
    long_path = "src/app/testdata/" + "nested_"*12 + "/" + "entry_"*12 + ".txt"
    zero_path = "src/app/testdata/empty"
    additions = [{"path":p,"bytes":len(b),"sha256":sha(b),"role":"fixture"} for p,b in [(long_path,b"\xff\n\x00"),(zero_path,b"")]]
    extended = archive([record("src/", kind=tarfile.DIRTYPE, mode=0o755),
                        record("src/app/testdata/", kind=tarfile.DIRTYPE, mode=0o755),
                        *records.values(),record(long_path,b"\xff\n\x00"),record(zero_path)])
    add("necessary directories USTAR prefix and empty file", "PASS", tar=extended, extra=additions)
    for name, code, mode in [
        ("missing chunk","ARTIFACT_UNAVAILABLE","missing"),
        ("extra chunk","ARTIFACT_SIZE","extra"),
        ("duplicate chunk index","ARTIFACT_SIZE","duplicate"),
        ("out of range chunk index","ARTIFACT_SIZE","index"),
        ("short chunk","ARTIFACT_SIZE","short"),
        ("wrong same-size chunk bytes","ARTIFACT_DIGEST","tamper"),
        ("chunk bytes unavailable","ARTIFACT_UNAVAILABLE","unavailable"),
    ]:
        add(name,code,mode=mode)
    add("whole bundle digest differs with valid chunks","ARTIFACT_DIGEST",wrong_digest=True)
    g=bytearray(gz0);g[0]^=1;add("invalid gzip magic","ARCHIVE_LAYOUT",gz=bytes(g))
    g=bytearray(gz0);g[3]=8;add("gzip filename metadata","ARCHIVE_LAYOUT",gz=bytes(g))
    add("multiple gzip members","ARCHIVE_LAYOUT",gz=gz0+gz0)
    add("gzip trailing nonzero","ARCHIVE_LAYOUT",gz=gz0+b"\x2a")
    add("gzip trailing zero","ARCHIVE_LAYOUT",gz=gz0+b"\x00")
    add("truncated gzip","ARCHIVE_LAYOUT",gz=gz0[:-1])
    g=bytearray(gz0);g[-8]^=1;add("gzip CRC mismatch","ARCHIVE_LAYOUT",gz=bytes(g))
    g=bytearray(gz0);g[-4]^=1;add("gzip ISIZE mismatch","ARCHIVE_LAYOUT",gz=bytes(g))
    add("bad TAR header checksum","ARCHIVE_LAYOUT",tar=head_change(src,0,1,b"X",False))
    for name,path in [("traversal","src/../outside.go"),("absolute","/src/app/app.go"),
                      ("backslash","src\\app\\app.go"),("percent encoding","src/app/%2e%2e/app.go"),
                      ("case substitution","src/app/APP.go"),("trailing dot","src/app/app.go."),
                      ("undeclared file","src/app/unlisted.txt")]:
        add(name,"ARCHIVE_LAYOUT",tar=changed(src,record(path,payloads[src])))
    add("duplicate regular file","ARCHIVE_LAYOUT",tar=archive([*records.values(),records[src]]))
    add("undeclared directory","ARCHIVE_LAYOUT",tar=archive([record("src/unknown/",kind=tarfile.DIRTYPE),*records.values()]))
    add("directory overlays declared file","ARCHIVE_LAYOUT",tar=archive([record(src+"/",kind=tarfile.DIRTYPE),*records.values()]))
    add("duplicate directory markers","ARCHIVE_LAYOUT",tar=archive([record("src/",kind=tarfile.DIRTYPE),record("src",kind=tarfile.DIRTYPE),*records.values()]))
    for name,kind in [("symbolic link",b"2"),("hard link",b"1"),("character device",b"3"),
                      ("FIFO",b"6"),("PAX",b"x"),("GNU long name",b"L"),("GNU sparse",b"S")]:
        add(name,"ARCHIVE_LAYOUT",tar=changed(src,record(src,kind=kind)))
    add("nonzero uid","ARCHIVE_LAYOUT",tar=changed(src,record(src,payloads[src],uid=100)))
    add("nonzero mtime","ARCHIVE_LAYOUT",tar=changed(src,record(src,payloads[src],mtime=1)))
    add("special mode","ARCHIVE_LAYOUT",tar=changed(src,record(src,payloads[src],mode=0o4755)))
    add("hidden string suffix","ARCHIVE_LAYOUT",tar=head_change(src,99,100,b"X"))
    add("base-256 size","ARCHIVE_LAYOUT",tar=head_change(src,124,125,b"\x80"))
    add("nonzero directory payload","ARCHIVE_LAYOUT",tar=archive([record("src/",b"x",kind=tarfile.DIRTYPE),*records.values()]))
    bad=bytearray(records[src]);bad[-1]=1
    add("nonzero file padding","ARCHIVE_LAYOUT",tar=changed(src,bytes(bad)))
    add("missing TAR end blocks","ARCHIVE_LAYOUT",tar=archive(records.values(),0))
    add("single TAR end block","ARCHIVE_LAYOUT",tar=archive(records.values(),1))
    add("trailing TAR archive","ARCHIVE_LAYOUT",tar=archive(records.values())+archive([records[src]]))
    add("excess zero end padding","ARCHIVE_LAYOUT",tar=archive(records.values(),22))
    add("missing source file","FILE_MISSING",tar=archive(v for k,v in records.items() if k!=src))
    add("missing dependency archive","ARCHIVE_MISSING",tar=archive(v for k,v in records.items() if k!=dep))
    for name,path,code in [("source",src,"FILE_DIGEST"),("dependency",dep,"ARCHIVE_DIGEST")]:
        data=payloads[path]
        add(name+" digest mismatch",code,tar=changed(path,record(path,bytes([data[0]^1])+data[1:])))
        add(name+" length mismatch",code,tar=changed(path,record(path,data+b"x")))
    add("declared member exceeds expanded payload budget","EXPANDED_LIMIT",
        tar=changed(src,header(src,m0["limits"]["expanded_bytes"]+1)+records[src][BLOCK:]))
    add("oversized decoded stream rejected at end-padding bound","ARCHIVE_LAYOUT",tar=archive(records.values())+bytes(1024*1024))
    # A valid, highly compressible payload at the exact declared byte budget
    # crosses multiple decoder output chunks without relying on chunk size.
    near_limit="src/app/testdata/exact-budget.bin"
    data=b"A"*(m0["limits"]["expanded_bytes"]-sum(f["bytes"] for f in m0["files"]))
    add("valid payload at exact expanded byte limit","PASS",
        tar=archive([*records.values(),record(near_limit,data)]),
        extra=[{"path":near_limit,"bytes":len(data),"sha256":sha(data),"role":"fixture"}])
    # The changed recipe has valid raw bytes and a freshly pinned descriptor.
    # It still differs from the authoritative graph-generated recipe.
    recipe_data=payloads[recipe]+b"# altered recipe\n"
    fd=next(copy.deepcopy(f) for f in m0["files"] if f["path"]==recipe)
    fd.update(bytes=len(recipe_data),sha256=sha(recipe_data))
    add("valid outer identity but graph recipe mismatch","RECIPE_MISMATCH",
        tar=changed(recipe,record(recipe,recipe_data)),replace=[fd])
    out={"format":"FL-CJSON-1-artifact-review-20261208",
         "notice":"Fixed synthetic bytes. All deep negatives rebind the outer artifact and Manifest independently; no executable toolchain or actual Guest evidence.",
         "cases":cases}
    with dest.open("x",encoding="utf-8") as f:
        json.dump(out,f,indent=2,sort_keys=True);f.write("\n")
    print("artifact cases",len(cases),"SHA256",sha(dest.read_bytes()))


if __name__=="__main__":
    main(Path(sys.argv[1]))
