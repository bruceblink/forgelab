#!/usr/bin/env python3
"""Verify the completeness of a probe test log, never attest to its runtime."""
import argparse
import collections
import hashlib
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent
EXPECTED = (ROOT / "checks.txt").read_text().splitlines()
EVENTS = {
    "TestGuestFilesystemSync": {"filesystem", "sync_returned_success"},
    "TestGuestPOSIXLock": {"posix_record_lock", "child_exit"},
    "TestGuestSharedMapping": {"shared_mapping", "child_exit"},
    "TestSQLiteIdentity": {"identity", "connection_config"},
    "TestSQLiteWriterLock": {"writer_conflict", "exact_rows_and_integrity"},
    "TestSQLiteCrossProcessWAL": {"child_exit", "sidecars", "exact_rows_and_integrity"},
    "TestSQLiteCheckpoint": {"checkpoint", "sidecars", "exact_rows_and_integrity"},
    "TestSQLiteRollbackReopen": {"exact_rows_and_integrity"},
    "TestSQLiteAbruptExitRecovery": {"child_exit", "sidecars", "wal_tail_structure", "recovery_scope", "exact_rows_and_integrity"},
}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("log", type=pathlib.Path)
    p.add_argument("--exit-code", required=True, type=int, help="actual test exit code captured by the execution harness")
    p.add_argument("--guest-candidate", action="store_true", help="also require reported linux/arm64 identity; still not a Guest attestation")
    args = p.parse_args()
    errors = []
    with args.log.open("rb") as f:
        data = f.read(65537)
    if len(data) > 65536:
        raise ValueError("log exceeds 64 KiB retained-output budget")
    lines = data.decode("utf-8", errors="strict").splitlines()
    states = collections.defaultdict(list)
    events = collections.defaultdict(set)
    identities = []
    for line in lines:
        m = re.fullmatch(r"--- (PASS|FAIL|SKIP): (Test\w+) \([^)]*\)", line)
        if m:
            states[m[2]].append(m[1])
        if " ADMISSION " in line:
            e = json.loads(line.split(" ADMISSION ", 1)[1])
            if e.get("schema") != "sqlite-guest-admission/v1" or e.get("check") not in EXPECTED or not isinstance(e.get("data"), dict):
                raise ValueError("unknown evidence schema/check or invalid payload")
            events[e["check"]].add(e["event"])
            if e["check"] == "TestSQLiteIdentity" and e["event"] == "identity":
                identities.append(e["data"])
    if args.exit_code != 0:
        errors.append("test exit code is not zero")
    if lines.count("PASS") != 1:
        errors.append("missing or duplicate package PASS")
    if set(states) != set(EXPECTED):
        errors.append("test set differs from checks.txt")
    for name in EXPECTED:
        if states[name] != ["PASS"]:
            errors.append(f"{name}: expected exactly one PASS, got {states[name]}")
        if not EVENTS[name] <= events[name]:
            errors.append(f"{name}: missing evidence events {sorted(EVENTS[name] - events[name])}")
    if len(identities) != 1:
        errors.append("expected exactly one SQLite identity record")
    else:
        identity = identities[0]
        if identity.get("go") != "go1.27.4" or identity.get("sqlite") != "3.54.1" or identity.get("gomaxprocs") != 1:
            errors.append("reported toolchain/SQLite/GOMAXPROCS mismatch")
        if args.guest_candidate and (identity.get("os"), identity.get("arch")) != ("linux", "arm64"):
            errors.append("reported Guest target is not linux/arm64")
    result = {"schema": "sqlite-guest-admission-log-check/v1", "probe_log_complete": not errors,
              "guest_accepted": False, "log_sha256": hashlib.sha256(data).hexdigest(),
              "bytes": len(data), "expected_checks": EXPECTED, "states": dict(states),
              "errors": errors,
              "required_external_evidence": "verified Runner Contract v2 manifest, dependency closure, actual Guest compile/link/test, identity, cleanup and output integrity; backing storage durability separately"}
    print(json.dumps(result, ensure_ascii=False, indent=2, sort_keys=True))
    return 1 if errors else 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, KeyError, TypeError) as e:
        print(json.dumps({"probe_log_complete": False, "guest_accepted": False, "error": str(e)}))
        sys.exit(1)
