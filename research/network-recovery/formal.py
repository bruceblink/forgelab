#!/usr/bin/env python3
"""Deterministic, resumable formal trial orchestrator.

This tool does not emulate Unkernel. It invokes an explicit runner adapter.
The default target is Unkernel so a host Linux command cannot be mistaken for
ForgeLab execution. No trial starts unless --execute is supplied.
"""
from __future__ import annotations

import argparse
import csv
import html
import json
import os
import random
import shlex
import subprocess
import sys
from collections import Counter, defaultdict
from pathlib import Path

from analyze import summarize

PROTOCOLS = ("tcp", "quic")
SCENARIOS = ("baseline", "jitter", "loss", "combined", "outage")
IDLES = ("0s", "3s", "10s")
REQUIRED = (
    "config.json", "client.jsonl", "server.jsonl", "network.jsonl",
    "client.exit", "server.exit", "summary.json",
    "client-netstat-before.txt", "client-netstat-after.txt",
    "server-netstat-before.txt", "server-netstat-after.txt",
)


def trial_matrix(reps: int, seed: int) -> list[dict]:
    if reps < 1:
        raise ValueError("reps must be positive")
    rows = [
        {"protocol": p, "scenario": s, "idle": idle, "rep": rep}
        for p in PROTOCOLS for s in SCENARIOS for idle in IDLES
        for rep in range(1, reps + 1)
    ]
    random.Random(seed).shuffle(rows)
    for index, row in enumerate(rows, 1):
        row["index"] = index
        row["trial_seed"] = seed + index
    return rows


def classify_exit(code: int | None, evidence_ok: bool, planned: bool = False) -> str:
    if planned:
        return "planned"
    if not evidence_ok:
        return "evidence_invalid"
    if code == 0:
        return "completed"
    if code == 3:
        return "deadline_or_progress_timeout"
    if code == 1:
        return "transport_or_protocol_error"
    return "harness_error"


def read_json_lines(path: Path) -> tuple[bool, str]:
    number = 0
    try:
        with path.open() as stream:
            for number, line in enumerate(stream, 1):
                if line.strip():
                    json.loads(line)
    except (OSError, json.JSONDecodeError) as exc:
        return False, f"{path.name}:line {number}: {exc}"
    return True, ""


def validate_evidence(path: Path, expected: dict) -> tuple[bool, str]:
    missing = [name for name in REQUIRED if not (path / name).is_file()]
    if missing:
        return False, "missing:" + ",".join(missing)
    try:
        config = json.loads((path / "config.json").read_text())
        summary = json.loads((path / "summary.json").read_text())
        if any(config.get(k) != expected[k] for k in ("protocol", "scenario", "idle")):
            return False, "config_mismatch"
        if not isinstance(summary, dict) or "valid" not in summary:
            return False, "summary_schema"
        for name in ("client.jsonl", "server.jsonl", "network.jsonl"):
            ok, reason = read_json_lines(path / name)
            if not ok:
                return False, reason
        int((path / "client.exit").read_text().strip())
        int((path / "server.exit").read_text().strip())
    except (OSError, ValueError, TypeError, json.JSONDecodeError) as exc:
        return False, f"decode:{exc}"
    if summary.get("valid") is not True:
        return False, "summary_invalid"
    try:
        analyzed = summarize(path)
    except (OSError, ValueError, KeyError, TypeError, json.JSONDecodeError) as exc:
        return False, f"analysis:{exc}"
    if analyzed.get("valid") is not True:
        return False, "analyzer_invalid"
    return True, ""


def atomic_write(path: Path, value: object) -> None:
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(value, indent=2, sort_keys=True) + "\n")
    temporary.replace(path)


def render_svg(groups: list[dict], output: Path) -> None:
    width, height = 1200, 80 + max(1, len(groups)) * 28
    bar_x, bar_w = 390, 650
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}">',
             '<style>text{font:12px sans-serif} .bg{fill:#e5e7eb}.bar{fill:#2563eb}</style>',
             '<text x="20" y="24" font-size="16">Formal trial completion fraction</text>']
    for i, group in enumerate(groups):
        y = 45 + i * 28
        label = f'{group["protocol"]}/{group["scenario"]}/{group["idle"]}'
        value = float(group.get("completed_fraction") or 0)
        parts.append(f'<text x="20" y="{y + 13}">{html.escape(label)}</text>')
        parts.append(f'<rect class="bg" x="{bar_x}" y="{y}" width="{bar_w}" height="16"/>')
        parts.append(f'<rect class="bar" x="{bar_x}" y="{y}" width="{bar_w * max(0, min(1, value)):.2f}" height="16"/>')
        parts.append(f'<text x="{bar_x + bar_w + 8}" y="{y + 13}">{value:.3f}</text>')
    parts.append("</svg>\n")
    output.write_text("\n".join(parts))


def aggregate(root: Path, rows: list[dict]) -> dict:
    groups: dict[tuple, list[dict]] = defaultdict(list)
    for row in rows:
        path = root / row["output"]
        try:
            summary = json.loads((path / "summary.json").read_text())
        except (OSError, json.JSONDecodeError):
            continue
        row = {**row, "summary": summary}
        if summary.get("valid") is True:
            config = summary.get("config", {})
            groups[(config.get("protocol"), config.get("scenario"), config.get("idle"))].append(row)
    result = []
    for (protocol, scenario, idle), items in sorted(groups.items()):
        statuses = Counter(item["summary"].get("status", "unknown") for item in items)
        durations = [item["summary"]["task_duration_us"] for item in items
                     if isinstance(item["summary"].get("task_duration_us"), (int, float))]
        result.append({
            "protocol": protocol, "scenario": scenario, "idle": idle,
            "n_valid": len(items), "statuses": dict(sorted(statuses.items())),
            "completed_fraction": statuses.get("completed", 0) / len(items),
            "task_duration_us": {
                "n": len(durations),
                "min": min(durations) if durations else None,
                "max": max(durations) if durations else None,
                "mean": sum(durations) / len(durations) if durations else None,
            },
        })
    classifications = Counter()
    status_file = root / "formal-status.jsonl"
    if status_file.exists():
        for line in status_file.read_text().splitlines():
            if line.strip():
                record = json.loads(line)
                classifications[record.get("classification", "unknown")] += 1
    return {
        "groups": result,
        "valid_trial_count": sum(g["n_valid"] for g in result),
        "classification_counts": dict(sorted(classifications.items())),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path("results/formal"))
    parser.add_argument("--reps", type=int, default=20)
    parser.add_argument("--seed", type=int, default=20261204)
    parser.add_argument("--target", choices=("unkernel",), default="unkernel")
    parser.add_argument("--runner", help="explicit adapter command; use {output}, {protocol}, {scenario}, {idle}")
    parser.add_argument("--execute", action="store_true", help="actually invoke the adapter")
    parser.add_argument("--resume", action="store_true", help="reuse validated completed trial directories")
    args = parser.parse_args()
    if args.execute and not args.runner:
        parser.error("--execute requires --runner")
    rows = trial_matrix(args.reps, args.seed)
    args.root.mkdir(parents=True, exist_ok=True)
    manifest = {
        "schema": 1, "target": args.target, "seed": args.seed,
        "reps": args.reps, "trial_count": len(rows),
        "runner": args.runner, "execution_requested": args.execute,
        "trials": rows,
    }
    atomic_write(args.root / "formal-manifest.json", manifest)
    status_path = args.root / "formal-status.jsonl"
    previous = {}
    if args.resume and status_path.exists():
        for line in status_path.read_text().splitlines():
            if line.strip():
                record = json.loads(line)
                previous[record["index"]] = record
    elif not args.resume:
        status_path.write_text("")
    command_template = shlex.split(args.runner) if args.runner else None
    status_by_index = dict(previous)
    for row in rows:
        output = args.root / f'{row["index"]:04d}-{row["protocol"]}-{row["scenario"]}-{row["idle"]}-{row["rep"]}'
        row["output"] = str(output.relative_to(args.root))
        prior = previous.get(row["index"])
        if prior and prior.get("classification") == "completed" and all(
            prior.get(key) == row.get(key)
            for key in ("protocol", "scenario", "idle", "rep", "trial_seed")
        ):
            prior_ok, _ = validate_evidence(output, row) if output.exists() else (False, "missing")
            if prior_ok:
                status_by_index[row["index"]] = {**prior, **row}
                continue
        evidence_ok, evidence_reason = validate_evidence(output, row) if output.exists() else (False, "not_run")
        code = None
        if args.execute and not evidence_ok:
            command = [part.format(output=str(output), **row) for part in command_template]
            output.parent.mkdir(parents=True, exist_ok=True)
            env = os.environ.copy()
            env["NETEM_SEED"] = str(row["trial_seed"])
            proc = subprocess.run(command, env=env, check=False)
            code = proc.returncode
            evidence_ok, evidence_reason = validate_evidence(output, row)
        classification = classify_exit(code, evidence_ok, planned=not args.execute and not evidence_ok)
        record = {**row, "classification": classification, "exit_code": code,
                  "evidence_reason": evidence_reason, "target": args.target}
        status_by_index[row["index"]] = record
    statuses = [status_by_index[index] for index in sorted(status_by_index)]
    status_path.write_text("\n".join(json.dumps(record, sort_keys=True) for record in statuses) + ("\n" if statuses else ""))
    summary = aggregate(args.root, rows)
    atomic_write(args.root / "aggregate.json", summary)
    with (args.root / "aggregate.csv").open("w", newline="") as stream:
        fields = ["protocol", "scenario", "idle", "n_valid", "completed_fraction", "statuses"]
        writer = csv.DictWriter(stream, fieldnames=fields)
        writer.writeheader()
        for group in summary["groups"]:
            writer.writerow({key: group.get(key) for key in fields})
    render_svg(summary["groups"], args.root / "completion.svg")
    print(json.dumps({"manifest": str(args.root / "formal-manifest.json"),
                      "status": str(status_path), **summary}, indent=2))
    return 0 if not args.execute or all(s.get("classification") == "completed" for s in statuses) else 1


if __name__ == "__main__":
    raise SystemExit(main())
