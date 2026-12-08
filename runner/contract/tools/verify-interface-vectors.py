#!/usr/bin/env python3
"""Independent fixed interface identity and byte-budget reference.

Only reads trusted fixtures. This is not an execution validator.
"""
import hashlib
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1] / "vectors"
manifest = json.loads((root / "g1-candidate-20261207/manifest.json").read_bytes())
v = json.loads((root / "g1-interface-20261208.json").read_bytes())

def sha(data):
    return hashlib.sha256(data).hexdigest()

graph = v["graph"]
archive = next(a for a in manifest["archives"] if a["import_path"] == graph["archive_import_path"])
assert graph["missing_import"] not in {a["import_path"] for a in manifest["archives"]}
archive["imports"].append(graph["missing_import"])
archive["imports"].sort()
raw = json.dumps(manifest, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode("ascii")
assert sha(raw) == graph["manifest_sha256"]
print("GRAPH MUTATION IDENTITY PASS", sha(raw))

def ancestors(path):
    parts = path.split("/")
    return ["/".join(parts[:i]) for i in range(1, len(parts) + 1)]

spellings = {a for f in manifest["files"] for a in ancestors(f["path"])}
conflict = v["ancestor_conflict"]
assert conflict["path"] not in {f["path"] for f in manifest["files"]}
assert any(a != b and a.lower() == b.lower() for a in ancestors(conflict["path"]) for b in spellings)
assert conflict["bytes"] == 0 and conflict["sha256"] == sha(b"")
print("ANCESTOR CASE CONFLICT PASS")

edit = v["edit"]
size = sum(f["bytes"] for f in manifest["files"])
old = next(f["bytes"] for f in manifest["files"] if f["path"] == edit["path"])
assert edit["path"] in manifest["editable_files"]
assert size == edit["base_file_total"]
assert size - old + edit["exact_utf8_bytes"] == manifest["limits"]["expanded_bytes"]
assert size - old + edit["over_utf8_bytes"] == manifest["limits"]["expanded_bytes"] + 1
assert edit["over_utf8_bytes"] <= 65536
print("DISTINCT EDIT AND WORKSPACE LIMITS PASS", edit["exact_utf8_bytes"], edit["over_utf8_bytes"])
print("FIXED INTERFACE REVIEW PASS")
