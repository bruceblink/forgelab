#!/usr/bin/env python3
"""Verify the independently pinned multi-slice cancellation fixture identity."""
import base64
import hashlib
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1] / "vectors"

def read(path):
    return json.loads((root / path).read_bytes())

def sha(data):
    return hashlib.sha256(data).hexdigest()

v = read("g1-cancellation-20261208.json")
source = next(c for c in read("g1-artifact-20261208.json")["cases"]
              if c["id"] == v["source_case"])
raw = b"".join(base64.b64decode(c, validate=True) for c in source["chunks_base64"])
raw += bytes(v["zero_tail_bytes"])
assert len(raw) == v["artifact"]["bytes"] > 4096
assert sha(raw) == v["artifact"]["sha256"]
offset = 0
for index, c in enumerate(v["artifact"]["chunks"]):
    data = raw[offset:offset+c["bytes"]]
    assert c["index"] == index and len(data) == c["bytes"] and sha(data) == c["sha256"]
    offset += c["bytes"]
assert offset == len(raw)
m = read("g1-candidate-20261207/manifest.json")
m["artifact"] = v["artifact"]
canonical = json.dumps(m, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode("ascii")
assert sha(canonical) == v["manifest_sha256"]
assert v["expected"] == "ARCHIVE_LAYOUT"
print("FIXED CANCELLATION VECTOR PASS", len(raw), v["manifest_sha256"])
