#!/usr/bin/env python3
"""Analyze one or more independent trials. No fabricated samples or imputation."""
import argparse
import json
import math
import statistics
from pathlib import Path


def load_events(path):
    with path.open() as f:
        return [json.loads(line) for line in f if line.strip()]


def percentile(values, p):
    values = sorted(values)
    if not values:
        return None
    return values[max(0, math.ceil(len(values) * p) - 1)]


def distribution(values):
    if not values:
        return dict(n=0, mean=None, p50=None, p95=None, max=None)
    return dict(n=len(values), mean=statistics.mean(values),
                p50=percentile(values, .5), p95=percentile(values, .95), max=max(values))


def mib(path):
    lines = path.read_text().splitlines()
    for a, b in zip(lines, lines[1:]):
        names, vals = a.split(), b.split()
        if names and vals and names[0] == vals[0] == "TcpExt:":
            if len(names) != len(vals):
                raise ValueError(f"bad MIB: {path}")
            return dict(zip(names[1:], map(int, vals[1:])))
    return {}


def summarize(path):
    config = json.loads((path / "config.json").read_text())
    client = load_events(path / "client.jsonl")
    server = load_events(path / "server.jsonl")
    network = load_events(path / "network.jsonl")
    starts = [e for e in client if e["event"] == "task_start"]
    ends = [e for e in client if e["event"] == "task_end"]
    code = int((path / "client.exit").read_text())
    if len(starts) != 1 or len(ends) != 1:
        return dict(path=str(path), config=config, valid=False, reason="missing or duplicate task terminal event", exit=code)
    start, end = starts[0], ends[0]
    expected_exit = {"completed": 0, "progress_timeout": 3, "overall_deadline": 3, "transport_or_protocol_error": 1}
    progress = [e for e in client if e["event"] == "progress"]
    expected_bytes = len(progress) * config["chunk"]
    target = config["count"] * config["chunk"]
    valid = (expected_exit.get(end["status"]) == code and end["bytes"] == expected_bytes
             and end["target_bytes"] == target
             and all(e["seq"] == i and e["bytes"] == i * config["chunk"]
                     for i, e in enumerate(progress, 1))
             and (end["status"] != "completed" or expected_bytes == target))
    # Each client receipt must have a corresponding validated server payload.
    server_validated = [e for e in server if e["event"] == "server_validated"]
    valid = (valid and len(server_validated) >= len(progress)
             and all(e["seq"] == i and e["bytes"] == i * config["chunk"]
                     for i, e in enumerate(server_validated, 1))
             and len(server_validated) <= config["count"])
    works = [e for e in client if e["event"] == "work_start"]
    work = works[0] if len(works) == 1 else None
    if len(works) > 1 or (progress and work is None):
        valid = False
    epoch = work["unix_ns"] if work else None

    def transport(events):
        # Filter to application phase and stop at observed terminal timestamp.
        es = [e for e in events if epoch is not None and epoch <= e["unix_ns"] <= end["unix_ns"]]
        if config["protocol"] == "quic":
            ms = [e for e in es if e["event"] == "quic_metrics"]
            pto = [e for e in es if e["event"] == "quic_timer_expired" and e["is_pto"]]
            counts = [e["count"] for e in es if e["event"] == "quic_pto_count"]
            params = [e["max_ack_delay_us"] for e in events if e["event"] == "quic_peer_parameters"]
            ack = params[-1] if params else None
            # RFC 9002 application-data base estimate, not the library's scheduled timer.
            estimates = [e["srtt_us"] + max(4*e["rttvar_us"], 1000) + ack for e in ms if e["srtt_us"] > 0 and ack is not None]
            return dict(srtt_us=distribution([e["srtt_us"] for e in ms if e["srtt_us"] > 0]),
                        rttvar_us=distribution([e["rttvar_us"] for e in ms if e["srtt_us"] > 0]),
                        pto_expiries=len(pto) if ms else None, max_pto_count=max(counts, default=None),
                        declared_lost_packets=sum(e["event"]=="quic_packet_lost" for e in es) if ms else None,
                        peer_max_ack_delay_us=ack, theoretical_base_pto_us=distribution(estimates))
        ms = [e for e in es if e["event"] == "tcp_info"]
        rto_samples = [e for e in ms if "total_rto" in e]
        return dict(srtt_us=distribution([e["srtt_us"] for e in ms if e["srtt_us"] > 0]),
                    rttvar_us=distribution([e["rttvar_us"] for e in ms if e["srtt_us"] > 0]),
                    kernel_rto_us=distribution([e["rto_us"] for e in ms]),
                    max_observed_backoff=max((e["backoff"] for e in ms),default=None),
                    observed_retransmission_delta=(ms[-1]["total_retrans"]-ms[0]["total_retrans"]) % (2**32) if len(ms)>=2 else None,
                    observed_rto_delta=(rto_samples[-1]["total_rto"]-rto_samples[0]["total_rto"]) % (2**16) if len(rto_samples)>=2 else None,
                    rto_counter_samples=len(rto_samples),
                    sample_errors=sum(e["event"]=="tcp_sample_error" for e in es))

    before = [e for e in network if e["event"] == "profile_blackhole_begin"]
    restored = [e for e in network if e["event"] == "profile_baseline_end" and before and e["unix_ns"] > before[0]["unix_ns"]]
    blackhole_end = [e for e in network if e["event"] == "profile_blackhole_end"]
    restore_begin = [e for e in network if e["event"] == "profile_baseline_begin" and before and e["unix_ns"] > before[0]["unix_ns"]]
    blackout_us = ((restore_begin[-1]["unix_ns"] - blackhole_end[-1]["unix_ns"]) / 1000
                   if restore_begin and blackhole_end else None)
    recovery = None
    if restored:
        t = restored[-1]["unix_ns"]
        later = [e for e in progress if e["unix_ns"] >= t]
        if later:
            recovery = (later[0]["unix_ns"] - t) / 1000
    gaps = [e["gap_us"] for e in progress]
    terminal_gap = (end["t_us"] - (progress[-1]["t_us"] if progress else work["t_us"])) if work else None
    mibs = {}
    for role in ("client", "server"):
        pre,post = (mib(path / f"{role}-netstat-{x}.txt") for x in ("before","after"))
        mibs[role] = {k: post[k]-pre[k] if k in pre and k in post and post[k]>=pre[k] else None
                      for k in ("TCPTimeouts","TCPLossProbes","TCPFastRetrans")}
    return dict(path=str(path), config=config, valid=valid, exit=code, status=end["status"],
                bytes=end["bytes"], target_bytes=target, task_duration_us=end["t_us"]-start["t_us"],
                work_duration_us=end["t_us"]-work["t_us"] if work else None,
                receipt_gap_us=distribution(gaps), terminal_no_progress_us=terminal_gap,
                outage_applied=bool(restored), blackhole_stable_us=blackout_us, recovery_after_restore_us=recovery,
                server_validated_bytes=len(server_validated)*config["chunk"],
                server_exit=int((path / "server.exit").read_text()) if (path / "server.exit").exists() else None,
                recovery_censored=bool(restored and recovery is None),
                client_transport=transport(client), server_transport=transport(server),
                namespace_tcp_mib_delta=mibs)


def main():
    p=argparse.ArgumentParser()
    p.add_argument("directories", nargs="+", type=Path)
    args=p.parse_args()
    rows=[summarize(path) for path in args.directories]
    if len(rows)==1:
        print(json.dumps(rows[0], indent=2, allow_nan=False))
    else:
        groups={}
        for row in rows:
            if not row["valid"]:
                continue
            c=row["config"]
            key=(c["protocol"],c["scenario"],c["idle"],c["overall_seconds"])
            groups.setdefault(key,[]).append(row)
        aggregates=[]
        for (protocol,scenario,idle,overall),rs in sorted(groups.items()):
            statuses={s:sum(r["status"]==s for r in rs) for s in sorted(set(r["status"] for r in rs))}
            aggregates.append(dict(protocol=protocol,scenario=scenario,idle=idle,overall_seconds=overall,n=len(rs),statuses=statuses,
                                   completed_fraction=statuses.get("completed",0)/len(rs),
                                   recovery_censored=sum(r["recovery_censored"] for r in rs),
                                   outage_not_applied=sum(scenario=="outage" and not r["outage_applied"] for r in rs),
                                   recovery_us=distribution([r["recovery_after_restore_us"] for r in rs if r["recovery_after_restore_us"] is not None]),
                                   max_receipt_gap_us=distribution([r["receipt_gap_us"]["max"] for r in rs if r["receipt_gap_us"]["max"] is not None]),
                                   task_duration_us=distribution([r["task_duration_us"] for r in rs])))
        print(json.dumps(dict(trials=rows,groups=aggregates),indent=2,allow_nan=False))
    if any(not r["valid"] for r in rows):
        raise SystemExit(1)


if __name__=="__main__":
    main()
