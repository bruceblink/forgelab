#!/usr/bin/env python3
"""Verify the retained synthetic historical go-sqldb WAL bytes, not Guest acceptance."""
import hashlib
import json
from pathlib import Path
import stat
import sys

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = Path("docs/audits/g2-history-wal-20261209")
SUMMARY = Path("docs/audits/g2-source-admission-20261209.json")
EXPECTED = {
    19: ("28a7f7cac901a5a1837a9d04989c61778ddea09e", "4d91bdf8c59550c9b98d53670c0a92c56bc92b1f",
         2501, "ce3306d62108fee8437329a8e889200c7caf1c5e35caa3ebfe5a77d1a1e46184"),
    20: ("87c5e1b40bfcfed0658e2b63b303c7168ad17428", "44552994bffd7896b4ae676f22b256695f5282d9",
         2475, "b845e2f82982388b7dd59372b9bc1eca959a1e5a73aeaf15949c4867b19abb5a"),
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def verify(root):
    root = Path(root)
    directory = root / ARCHIVE
    require(stat.S_ISDIR(directory.lstat().st_mode), "archive is not a regular directory")
    require(stat.S_ISREG((root / SUMMARY).lstat().st_mode), "summary is not a regular file")
    records = json.loads((root / SUMMARY).read_bytes())["historical_wal"]
    require(isinstance(records, list) and len(records) == len(EXPECTED), "historical record count mismatch")
    require(all(type(row["source_pr"]) is int for row in records), "invalid historical PR identity")
    by_pr = {row["source_pr"]: row for row in records}
    require(set(by_pr) == set(EXPECTED), "historical PR set mismatch")
    expected_files = {"README.md"} | {f"history{pr}-original.wal" for pr in EXPECTED}
    require({p.name for p in directory.iterdir()} == expected_files, "archive file set mismatch")
    require(stat.S_ISREG((directory / "README.md").lstat().st_mode), "README is not a regular file")
    for pr, (commit, tree, size, digest) in EXPECTED.items():
        row = by_pr[pr]
        require((row["commit"], row["tree"], row["bytes"], row["sha256"], row["rows"])
                == (commit, tree, size, digest, 15), f"PR {pr}: source record mismatch")
        require(row["independent_generation_match"] is True
                and row["native_stage05_verification"] == "PASS", f"PR {pr}: reference evidence mismatch")
        file = directory / f"history{pr}-original.wal"
        require(stat.S_ISREG(file.lstat().st_mode), f"PR {pr}: not a regular file")
        data = file.read_bytes()
        require(len(data) == size, f"PR {pr}: byte length mismatch")
        require(hashlib.sha256(data).hexdigest() == digest, f"PR {pr}: SHA-256 mismatch")
    return len(EXPECTED)


if __name__ == "__main__":
    try:
        count = verify(ROOT)
    except (OSError, KeyError, TypeError, ValueError) as exc:
        print(f"G2 HISTORICAL WAL BLOCKED: {exc}", file=sys.stderr)
        sys.exit(1)
    print(f"G2 HISTORICAL WAL BYTE RETENTION PASS: {count}/{len(EXPECTED)}; Guest acceptance NOT_RUN")
