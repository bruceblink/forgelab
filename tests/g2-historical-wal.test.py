#!/usr/bin/env python3
import importlib.util
import json
from pathlib import Path
import shutil
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("wal_verifier", ROOT / "scripts/verify-g2-historical-wal.py")
verifier = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verifier)


class RetentionTest(unittest.TestCase):
    def setUp(self):
        self.scratch = tempfile.TemporaryDirectory()
        self.addCleanup(self.scratch.cleanup)
        self.root = Path(self.scratch.name)
        self.directory = self.root / verifier.ARCHIVE
        shutil.copytree(ROOT / verifier.ARCHIVE, self.directory)
        self.summary = self.root / verifier.SUMMARY
        shutil.copyfile(ROOT / verifier.SUMMARY, self.summary)
        self.wal = self.directory / "history19-original.wal"

    def test_valid(self):
        self.assertEqual(verifier.verify(self.root), 2)

    def test_same_size_corruption(self):
        data = self.wal.read_bytes()
        self.wal.write_bytes(bytes([data[0] ^ 1]) + data[1:])
        with self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
            verifier.verify(self.root)

    def test_truncation(self):
        self.wal.write_bytes(self.wal.read_bytes()[:-1])
        with self.assertRaisesRegex(ValueError, "byte length mismatch"):
            verifier.verify(self.root)

    def test_missing_or_extra_file(self):
        self.wal.unlink()
        with self.assertRaisesRegex(ValueError, "file set mismatch"):
            verifier.verify(self.root)
        shutil.copyfile(ROOT / verifier.ARCHIVE / self.wal.name, self.wal)
        (self.directory / "unexpected.wal").write_bytes(b"x")
        with self.assertRaisesRegex(ValueError, "file set mismatch"):
            verifier.verify(self.root)

    def test_symlink(self):
        self.wal.unlink()
        self.wal.symlink_to(ROOT / verifier.ARCHIVE / self.wal.name)
        with self.assertRaisesRegex(ValueError, "not a regular file"):
            verifier.verify(self.root)

    def test_mismatched_source_record(self):
        record = json.loads(self.summary.read_text())
        record["historical_wal"][0]["commit"] = "0" * 40
        self.summary.write_text(json.dumps(record))
        with self.assertRaisesRegex(ValueError, "source record mismatch"):
            verifier.verify(self.root)


if __name__ == "__main__":
    unittest.main()
