#!/usr/bin/env python3
"""Verify the fixed G2 evidence index; raw bytes require an explicit private archive."""
import argparse
import hashlib
import json
from pathlib import Path
import stat
import sys

ROOT = Path(__file__).resolve().parents[1]
SUMMARY = Path("docs/audits/g2-source-admission-20261209.json")
INDEX = Path("docs/audits/g2-raw-evidence-20261209.json")
SUMMARY_SHA256 = "fa9a9a58034e201be6d27a897efae78487b470b406b7fa234afb76fc0a18bb67"
INDEX_SHA256 = "eceef06a1efc43ea0b0f1baddb280026a4295a5280e4026b12170ba83a277cef"
SUPPLEMENTAL = {f"stage{i:02d}-modules.json" for i in range(1, 6)} | {
    "errgroup-module-error.log", "errgroup-modules.json", "errgroup-starter-tagged.json",
    "errgroup-starter-negative.json", "errgroup-starter-negative.exit",
    "history19-generate.log", "history19-verify.log",
    "history20-generate.log", "history20-verify.log", "tags.txt",
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def checked_json(data, expected, label):
    require(digest(data) == expected, label + " digest mismatch")
    return json.loads(data)


def read_regular(path):
    require(stat.S_ISREG(path.lstat().st_mode), f"not a regular file: {path.name}")
    return path.read_bytes()


def validate_index(summary_bytes, index_bytes):
    summary = checked_json(summary_bytes, SUMMARY_SHA256, "historical summary")
    index = checked_json(index_bytes, INDEX_SHA256, "retention index")
    require(index["format"] == "forgelab-g2-raw-evidence-retention-v1", "index format mismatch")
    require(index["historical_summary_sha256"] == SUMMARY_SHA256, "summary binding mismatch")
    expected = {row["name"] + "-" + suffix: sha
                for row in summary["sources"] for suffix, sha in row["raw_sha256"].items()}
    require(len(expected) == 30 and len(SUPPLEMENTAL) == 15 and not expected.keys() & SUPPLEMENTAL,
            "fixed record set mismatch")
    rows = index["records"]
    require(len(rows) == 45, "record count mismatch")
    require([r["name"] for r in rows] == sorted(set(expected) | SUPPLEMENTAL),
            "missing, duplicate, unexpected or unordered record")
    for row in rows:
        name = row["name"]
        require(type(row["bytes"]) is int and row["bytes"] >= 0, "invalid byte size")
        require(len(row["sha256"]) == 64 and all(c in "0123456789abcdef" for c in row["sha256"]),
                "invalid SHA-256")
        if name in expected:
            require(row["binding"] == "historical_summary" and row["sha256"] == expected[name],
                    "historical record binding mismatch")
        else:
            require(row["binding"] == "supplemental_snapshot", "supplemental binding mismatch")
    require(index["historical_records"] == 30 and index["supplemental_records"] == 15
            and index["total_bytes"] == sum(row["bytes"] for row in rows), "index totals mismatch")
    return rows


def verify_files(directory, records):
    require(stat.S_ISDIR(directory.lstat().st_mode), "raw evidence directory is not regular")
    names = [row["name"] for row in records]
    require(all(name not in ("", ".", "..") and Path(name).name == name and "\\" not in name
                for name in names) and len(set(names)) == len(names), "unsafe or duplicate record name")
    require({p.name for p in directory.iterdir()} == set(names), "raw evidence file set mismatch")
    for row in records:
        data = read_regular(directory / row["name"])
        require(len(data) == row["bytes"], f"byte size mismatch: {row['name']}")
        require(digest(data) == row["sha256"], f"SHA-256 mismatch: {row['name']}")


def verify_archive(directory, summary_bytes, index_bytes, records):
    require(stat.S_ISDIR(directory.lstat().st_mode), "archive root is not regular")
    require({p.name for p in directory.iterdir()} == {"raw", "index.json", "summary.json"},
            "archive root file set mismatch")
    require(read_regular(directory / "summary.json") == summary_bytes, "archive summary mismatch")
    require(read_regular(directory / "index.json") == index_bytes, "archive index mismatch")
    verify_files(directory / "raw", records)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--index-only", action="store_true", help="verify repository index, not raw bytes")
    mode.add_argument("--archive", type=Path, help="verify actual private archive files")
    args = parser.parse_args()
    try:
        summary = read_regular(ROOT / SUMMARY)
        index = read_regular(ROOT / INDEX)
        records = validate_index(summary, index)
        if args.index_only:
            print("G2 RAW EVIDENCE INDEX PASS: 45 records; RAW BYTES NOT CHECKED")
        else:
            verify_archive(args.archive, summary, index, records)
            print("G2 PRIVATE RAW EVIDENCE PASS: 45/45 files; 2714163 bytes; Guest NOT_RUN")
    except (OSError, KeyError, TypeError, ValueError) as exc:
        print(f"G2 RAW EVIDENCE BLOCKED: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
