#!/usr/bin/env python3
"""Strict DBR-01 smoke evidence verifier; never grants formal Runner acceptance."""
import argparse
import collections
import hashlib
import json
import math
from pathlib import Path
import re

CHECKS = {"TestDBR01Admission", "TestDBR01Policy", "TestDBR01Atomicity", "TestDBR01Smoke"}
PLAN = [
    ("fixed", "paced"), ("direct", "burst"), ("adaptive", "paced"),
    ("direct", "paced"), ("fixed", "burst"), ("adaptive", "burst"),
]
COUNT = 36
DEADLINE = 20_000_000
SQLITE_VERSION = "3.54.1"
SQLITE_SOURCE_ID = "2026-10-16 14:45:20 555e07ef33f69a0957d24d8e555b702464a131d6f1607f4c3c1e4551e8e6ca76"
KERNEL = "041e9575851adc93bd7f3b99a7e5fb00cc94db88326bff521371262de22270e9"
STATES = {"committed", "committed_late", "rejected_full", "cancel_before_admit",
          "cancel_queued", "busy_exhausted"}


def require(ok, msg):
    if not ok:
        raise ValueError(msg)


def decode(s):
    def pairs(items):
        obj = {}
        for k, v in items:
            require(k not in obj, f"duplicate key: {k}")
            obj[k] = v
        return obj
    return json.loads(s, object_pairs_hook=pairs,
                      parse_constant=lambda v: (_ for _ in ()).throw(ValueError(v)))


def integer(v):
    return type(v) is int


def quantiles(values):
    a = sorted(values)
    if not a:
        return {"n": 0}
    return {"n": len(a), **{f"p{p}_ms": a[math.ceil(len(a)*p/100)-1]/1e6
                            for p in (50, 95, 99)}, "max_ms": a[-1]/1e6}


def validate_trial(tr, expected, guest):
    mode, load = expected
    require((tr["mode"], tr["load"]) == expected, "case/order mismatch")
    require(tr["go"] == "go1.27.4" and tr["os"] == "linux"
            and tr["gomaxprocs"] == 1 and tr["sqlite"] == SQLITE_VERSION
            and tr["source_id"] == SQLITE_SOURCE_ID,
            "runtime identity mismatch")
    require(tr["arch"] == "arm64" if guest else tr["arch"] in ("amd64", "arm64"),
            "architecture mismatch")
    require(tr["integrity"] == "ok" and integer(tr["rows"])
            and integer(tr["queue_peak_observed"]) and 0 <= tr["queue_peak_observed"] <= 8,
            "integrity or queue bound")
    requests = tr["requests"]
    txs = tr["transactions"] or []
    require(len(requests) == COUNT, "request count mismatch")
    members = {}
    for i, tx in enumerate(txs, 1):
        require(all(integer(tx[k]) for k in ("id", "start_ns", "commit_ns", "end_ns", "busy")),
                "transaction numeric type")
        require(tx["id"] == i and 0 <= tx["start_ns"] <= tx["end_ns"]
                and 0 <= tx["busy"] <= 5, "transaction identity/time/busy")
        require(1 <= len(tx["members"]) <= {"direct": 1, "fixed": 4, "adaptive": 8}[mode],
                "batch size")
        if tx["status"] == "committed":
            require(tx["start_ns"] <= tx["commit_ns"] <= tx["end_ns"]
                    and tx["busy"] <= 4 and not tx.get("error"), "invalid commit")
        else:
            require(tx["status"] == "busy_exhausted" and tx["busy"] == 5
                    and tx["commit_ns"] == -1 and not tx.get("error"), "invalid tx failure")
        for rid in tx["members"]:
            require(integer(rid) and 1 <= rid <= COUNT and rid not in members, "duplicate/invalid member")
            members[rid] = tx
    counts = collections.Counter()
    committed, queue, service, end_to_end, schedule_delay = [], [], [], [], []
    for i, r in enumerate(requests):
        require(all(integer(r[k]) for k in ("id", "scheduled_ns", "dispatch_ns", "claim_ns", "end_ns", "batch")),
                "request numeric type")
        scheduled = i*2_000_000 if load == "paced" else (i//12)*12_000_000
        due = scheduled + DEADLINE
        require(r["id"] == i+1 and r["scheduled_ns"] == scheduled
                and scheduled <= r["dispatch_ns"] <= r["end_ns"] and r["status"] in STATES,
                "request identity/time/status")
        counts[r["status"]] += 1
        schedule_delay.append(r["dispatch_ns"] - scheduled)
        end_to_end.append(r["end_ns"] - scheduled)
        if r["batch"] == 0:
            require(r["id"] not in members and r["claim_ns"] == -1, "invalid unclaimed request")
            if r["status"] == "rejected_full":
                require(r["dispatch_ns"] < due and r["end_ns"] == r["dispatch_ns"], "invalid rejection")
            elif r["status"] == "cancel_before_admit":
                require(r["dispatch_ns"] >= due and r["end_ns"] == r["dispatch_ns"], "invalid pre-admit cancellation")
            elif r["status"] == "cancel_queued":
                require(r["dispatch_ns"] < due <= r["end_ns"], "invalid queued cancellation")
            else:
                raise ValueError("unclaimed request has transaction status")
        else:
            tx = members.get(r["id"])
            require(tx is not None and tx["id"] == r["batch"]
                    and r["dispatch_ns"] <= r["claim_ns"] < due
                    and r["claim_ns"] <= tx["start_ns"] and tx["end_ns"] == r["end_ns"],
                    "request/transaction linkage")
            want = tx["status"]
            if want == "committed":
                want = "committed_late" if r["end_ns"] >= due else "committed"
                committed.append(r["end_ns"] - scheduled)
            require(r["status"] == want, "terminal state mismatch")
            queue.append(r["claim_ns"] - r["dispatch_ns"])
            service.append(r["end_ns"] - r["claim_ns"])
    require(len(committed) == tr["rows"], "committed row count mismatch")
    elapsed = max(r["end_ns"] for r in requests)
    commit_txs = [tx for tx in txs if tx["status"] == "committed"]
    require(elapsed > 0, "invalid elapsed time")
    return {
        "mode": mode, "load": load, "offered": COUNT, "rows": tr["rows"],
        "outcomes": {state: counts[state] for state in sorted(STATES)},
        "committed_rows_per_second": tr["rows"]*1e9/elapsed,
        "elapsed_ms": elapsed/1e6, "queue_peak_observed": tr["queue_peak_observed"],
        "transactions": len(txs), "committed_transactions": len(commit_txs),
        "busy_attempts": sum(tx["busy"] for tx in txs),
        "committed_batch_sizes": [len(tx["members"]) for tx in commit_txs],
        "dispatch_delay": quantiles(schedule_delay),
        "queue_to_claim": quantiles(queue), "claimed_service": quantiles(service),
        "all_terminal_e2e": quantiles(end_to_end), "committed_e2e": quantiles(committed),
        "commit_call": quantiles([tx["end_ns"]-tx["commit_ns"] for tx in commit_txs]),
    }


def verify(log, guest):
    require(len(log) <= 65536, "output exceeds budget")
    lines = log.decode("utf-8", errors="strict").splitlines()
    found = collections.defaultdict(list)
    for line in lines:
        m = re.fullmatch(r"--- (PASS|FAIL|SKIP): (Test\w+) \([^)]*\)", line)
        if m:
            found[m[2]].append(m[1])
    require(set(found) == CHECKS and all(v == ["PASS"] for v in found.values())
            and lines.count("PASS") == 1, "incomplete or failed tests")
    plans = [decode(x[len("DBR01_PLAN "):]) for x in lines if x.startswith("DBR01_PLAN ")]
    require(len(plans) == 1 and plans[0] == {"schema": "dbr01-smoke/v1", "seed": 20261206,
            "cases": [{"mode": a, "load": b} for a, b in PLAN]}, "plan mismatch")
    trials = [decode(x[len("DBR01_TRIAL "):]) for x in lines if x.startswith("DBR01_TRIAL ")]
    require(len(trials) == len(PLAN), "missing or duplicate trials")
    require(len({t["source_id"] for t in trials}) == 1
            and all(t["source_id"] == SQLITE_SOURCE_ID for t in trials),
            "mixed or unexpected SQLite sources")
    return {"schema": "dbr01-verified-smoke/v1", "scope": "guest-diagnostic" if guest else "host-reference",
            "formal_accepted": False, "checks": sorted(CHECKS), "log_sha256": hashlib.sha256(log).hexdigest(),
            "log_bytes": len(log), "trials": [validate_trial(t, c, guest) for t, c in zip(trials, PLAN)],
            "limitation": "one short pilot per case; no performance inference, persistent storage or formal Runner acceptance"}


def verify_guest(directory):
    report = decode((directory/"report.json").read_text())
    expected = (directory/"fixture.sha256").read_text().strip()
    require(re.fullmatch("[0-9a-f]{64}", expected) is not None, "invalid binary digest")
    require(report["scope"] == "developer-diagnostic-only"
            and report["kernel_release"] == "v0.3.0-261129-61519ce"
            and report["kernel_sha256"] == KERNEL
            and report["binary_sha256"] == expected == report["guest_binary_sha256"]
            and report["support"]["ok"] is True
            and report["exit_code"] == 0 and report["end"] == {"type": "exit", "code": 0}
            and report["output_truncated"] is False and report["guest_stop"]["kind"] == "stopped"
            and report["guest_stop"]["code"] == 0 and report["errors"] == []
            and report["browser_version"], "Guest evidence invalid")
    log = (directory/"guest-probe.log").read_bytes()
    require(log == (report["stdout"]+report["stderr"]).encode(), "report/log mismatch")
    result = verify(log, True)
    result["kernel_sha256"] = KERNEL
    result["binary_sha256"] = expected
    result["browser_version"] = report["browser_version"]
    return result


def main():
    p = argparse.ArgumentParser(description=__doc__)
    group = p.add_mutually_exclusive_group(required=True)
    group.add_argument("--guest", type=Path)
    group.add_argument("--host-log", type=Path)
    a = p.parse_args()
    try:
        r = verify_guest(a.guest) if a.guest else verify(a.host_log.read_bytes(), False)
    except (ValueError, OSError, KeyError, TypeError, IndexError) as e:
        p.exit(1, f"BLOCKED: {e}\n")
    print(json.dumps(r, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
