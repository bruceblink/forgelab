#!/usr/bin/env python3
"""Independent review of fixed artifact identities and positive file payloads.

This is not an alternate runtime extractor. Negative expected classifications
are exercised by the same JS validator in Node and Chromium. Only the fixed,
trusted positive cases are opened with Python tarfile; no filesystem extraction.
"""
import base64
import copy
import hashlib
import io
import json
from pathlib import Path
import tarfile
import zlib
from collections import Counter

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / "vectors/g1-candidate-20261207"
CORPUS = ROOT / "vectors/g1-artifact-20261208.json"


def read(p):
    return json.loads(p.read_bytes())


def sha(b):
    return hashlib.sha256(b).hexdigest()


def canonical(x):
    return json.dumps(x, sort_keys=True, ensure_ascii=True, separators=(",", ":")).encode("ascii")


m0 = read(BASE / "manifest.json")
b0 = read(BASE / "bundle.json")
cases = read(CORPUS)["cases"]
ids = set()
counts = Counter()
for case in cases:
    assert case["id"] not in ids
    ids.add(case["id"])
    counts[case["expected"]] += 1
    m = copy.deepcopy(m0)
    m["artifact"] = case["artifact"]
    modifications = {f["path"]: f for f in case.get("replace_files", [])}
    m["files"] = [modifications.get(f["path"], f) for f in m["files"]] + case.get("extra_files", [])
    m["files"].sort(key=lambda f: f["path"])
    assert sha(canonical(m)) == case["manifest_sha256"], case["id"]
    chunks = [base64.b64decode(b, validate=True) for b in
              (b0["chunks"] if case["bundle"] == "base" else case["chunks_base64"])]
    assert m["artifact"]["chunks"] == [
        {"index": i, "bytes": len(b), "sha256": sha(b)} for i, b in enumerate(chunks)]
    raw = b"".join(chunks)
    assert len(raw) == m["artifact"]["bytes"]
    if case["name"] == "whole bundle digest differs with valid chunks":
        assert sha(raw) != m["artifact"]["sha256"]
    else:
        assert sha(raw) == m["artifact"]["sha256"]
    if case["expected"] != "PASS":
        continue
    decoder = zlib.decompressobj(wbits=31)
    payload = decoder.decompress(raw, 1024*1024)
    assert decoder.eof and not decoder.unconsumed_tail and not decoder.unused_data
    assert len(payload) == case["tar_bytes"]
    files = {f["path"]: f for f in m["files"]}
    ancestors = {"/".join(p.split("/")[:i]) for p in files for i in range(1, len(p.split("/")))}
    seen, actual = set(), set()
    total = 0
    with tarfile.open(fileobj=io.BytesIO(payload), mode="r:") as tar:
        for member in tar:
            name = member.name.rstrip("/") if member.isdir() else member.name
            assert name not in seen
            seen.add(name)
            if member.isdir():
                assert name in ancestors and member.size == 0
                continue
            assert member.isfile() and name in files
            b = tar.extractfile(member).read()
            descriptor = files[name]
            assert len(b) == member.size == descriptor["bytes"] and sha(b) == descriptor["sha256"]
            actual.add(name)
            total += len(b)
        assert len(payload)-tar.offset>=1024 and not any(payload[tar.offset:])
    assert actual == files.keys()
    assert total == case["expanded_bytes"] <= m["limits"]["expanded_bytes"]
    projection = {"module_path":m["module_path"],"files":[
        {k:f[k] for k in ("path","bytes","sha256")} for f in m["files"] if f["role"] in ("source","fixture")]}
    assert sha(canonical(projection)) == case["base_module_sha256"]
    print("POSITIVE FILE PAYLOADS PASS",case["id"],len(files),total,len(payload))
print("FIXED OUTER IDENTITIES PASS",len(ids))
print("EXPECTED CLASSIFICATIONS",json.dumps(counts,sort_keys=True))
print("CORPUS SHA256",sha(CORPUS.read_bytes()))
