#!/usr/bin/env python3
"""Independently review the fixed synthetic result evidence, not Guest results."""
import hashlib
import json
from pathlib import Path

from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[1]
VECTORS = ROOT / "vectors"
CANDIDATE = VECTORS / "g1-candidate-20261207"


def load(path):
    return json.loads(path.read_bytes())


v = load(VECTORS / "g1-result-evidence-20261207.json")
registry = load(CANDIDATE / "registry.json")
manifest = load(CANDIDATE / "manifest.json")
expected = load(CANDIDATE / "expected.json")
request_schema = load(ROOT / "schema/request.schema.json")
event_schema = load(ROOT / "schema/event.schema.json")
Draft202012Validator(request_schema).validate(v["request"])
Draft202012Validator(event_schema).validate(v["success_event"])

# A second implementation checks the literal raw bytes and offsets. It never
# uses the JavaScript validator or regenerates the checked-in expected values.
seen_ids = set()
for case in v["evidence_cases"]:
    assert case["id"] not in seen_ids
    seen_ids.add(case["id"])
    raw = bytes.fromhex(case["raw_hex"])
    assert len(raw) <= 65536
    assert [r["package"] for r in case["ranges"]] == [
        p for p, started in zip(registry["targets"], case["started"]) if started
    ]
    counts = {name: [] for name in registry["checks"]}
    unknown = set()
    previous = 0
    for r in case["ranges"]:
        start, end = r["start"], r["end"]
        assert previous <= start <= end <= len(raw)
        previous = end
        # Inspect byte lines, not JavaScript string offsets or Unicode lengths.
        for line in raw[start:end].split(b"\n")[:-1]:
            line = line.removesuffix(b"\r")
            if not line.startswith(b"--- "):
                continue
            state, sep, tail = line[4:].partition(b": ")
            if not sep or state not in (b"PASS", b"FAIL", b"SKIP"):
                continue
            name, sep, elapsed = tail.partition(b" (")
            if not sep or not name or not elapsed.endswith(b")") or b"/" in name:
                continue
            if any(ch in name for ch in (b" ", b"\r", b"\t")) or b"(" in elapsed or b")" in elapsed[:-1] or not elapsed[:-1]:
                continue
            full = r["package"] + "::" + name.decode("utf-8", errors="replace")
            if full not in counts:
                unknown.add(full)
                continue
            counts[full].append({b"PASS": "passed", b"FAIL": "failed", b"SKIP": "skipped"}[state])
    checks = [{"name": name, "state": "invalid" if len(states) > 1 else states[0] if states else "not_run"}
              for name, states in counts.items()]
    assert checks == case["checks"], case["id"]
    assert sorted(unknown) == case["unknown"], case["id"]
    assert (bool(checks) and not unknown and all(c["state"] == "passed" for c in checks)) == case["complete"]
    print("RAW EVIDENCE PASS", case["id"], "bytes", len(raw))

e = v["success_event"]
r = e["result"]
case = v["evidence_cases"][0]
raw = bytes.fromhex(case["raw_hex"])
for field in ("contract_version", "run_id", "experiment", "revision"):
    assert e[field] == v["request"][field]
assert r["manifest_sha256"] == expected["manifest_sha256"] == registry["manifest_sha256"]
assert r["artifact_sha256"] == expected["artifact_sha256"] == manifest["artifact"]["sha256"]
assert r["base_module_sha256"] == r["effective_module_sha256"] == expected["base_module_sha256"]
assert r["source"] == {k: val for k, val in manifest["source"].items() if k != "provenance_file"}
assert r["toolchain"] == {k: val for k, val in manifest["toolchain"].items() if k not in ("compiler_file", "linker_file")}
assert r["unkernel"] == manifest["unkernel"]
assert [u["id"] for u in r["compile_units"]] == registry["units"]
assert [t["package"] for t in r["test_binaries"]] == registry["targets"]
assert r["checks"] == case["checks"]
assert r["resource_measurements"]["output_bytes"] == len(raw)
assert r["output"] == raw.decode("utf-8", errors="replace")
print("FIXED RESULT IDENTITY AND STRUCTURE PASS")
print("CORPUS SHA256", hashlib.sha256((VECTORS / "g1-result-evidence-20261207.json").read_bytes()).hexdigest())
print("INDEPENDENT RESULT REVIEW PASS", len(seen_ids), "cases; synthetic, not execution attestation")
