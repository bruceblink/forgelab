#!/usr/bin/env python3
"""Export observed events as CSV, aligned by wall time on the same host."""
import argparse
import csv
import sys
from pathlib import Path
from analyze import load_events

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("trial", type=Path)
    args = p.parse_args()
    client = load_events(args.trial / "client.jsonl")
    server = load_events(args.trial / "server.jsonl")
    network = load_events(args.trial / "network.jsonl")
    starts = [e for e in client if e["event"] == "task_start"]
    if len(starts) != 1:
        raise ValueError("missing or duplicate task_start")
    epoch = starts[0]["unix_ns"]
    rows = client + server + [dict(e, role="router") for e in network]
    keys = ["elapsed_ms", "unix_ns", "t_us", "role", "protocol", "event",
            "seq", "bytes", "gap_us", "srtt_us", "rttvar_us", "rto_us",
            "total_rto", "backoff", "total_retrans", "count", "is_pto",
            "encryption_level", "timer_deadline_unix_ns", "packet", "reason",
            "status", "error"]
    writer = csv.DictWriter(sys.stdout, fieldnames=keys, extrasaction="ignore")
    writer.writeheader()
    for e in sorted(rows, key=lambda e: e["unix_ns"]):
        writer.writerow(dict(e, elapsed_ms=(e["unix_ns"] - epoch) / 1e6))

if __name__ == "__main__":
    main()
