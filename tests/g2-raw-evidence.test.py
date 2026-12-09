#!/usr/bin/env python3
import importlib.util
from pathlib import Path
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("raw_verifier", ROOT / "scripts/verify-g2-raw-evidence.py")
v = importlib.util.module_from_spec(spec)
spec.loader.exec_module(v)


class RawEvidenceTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.directory = Path(self.tmp.name)
        self.raw = self.directory / "raw"
        self.raw.mkdir()
        self.data = b"synthetic regression fixture"
        self.rows = [{"name": "record.json", "bytes": len(self.data), "sha256": v.digest(self.data)}]
        self.file = self.raw / "record.json"
        self.file.write_bytes(self.data)
        self.summary = (ROOT / v.SUMMARY).read_bytes()
        self.index = (ROOT / v.INDEX).read_bytes()

    def test_fixed_index(self):
        self.assertEqual(len(v.validate_index(self.summary, self.index)), 45)

    def test_summary_mutation(self):
        with self.assertRaisesRegex(ValueError, "historical summary digest mismatch"):
            v.validate_index(self.summary + b" ", self.index)

    def test_index_mutation(self):
        with self.assertRaisesRegex(ValueError, "retention index digest mismatch"):
            v.validate_index(self.summary, self.index + b" ")

    def test_verify_files(self):
        v.verify_files(self.raw, self.rows)

    def test_tampered_bytes(self):
        self.file.write_bytes(b"X" + self.data[1:])
        with self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
            v.verify_files(self.raw, self.rows)

    def test_truncated_file(self):
        self.file.write_bytes(self.data[:-1])
        with self.assertRaisesRegex(ValueError, "byte size mismatch"):
            v.verify_files(self.raw, self.rows)

    def test_missing_extra(self):
        self.file.unlink()
        with self.assertRaisesRegex(ValueError, "file set mismatch"):
            v.verify_files(self.raw, self.rows)
        self.file.write_bytes(self.data)
        (self.raw / "extra.json").write_bytes(b"extra")
        with self.assertRaisesRegex(ValueError, "file set mismatch"):
            v.verify_files(self.raw, self.rows)

    def test_symlink(self):
        self.file.unlink()
        target = self.directory / "other.json"
        target.write_bytes(self.data)
        self.file.symlink_to(target)
        with self.assertRaisesRegex(ValueError, "not a regular file"):
            v.verify_files(self.raw, self.rows)

    def test_unsafe_path(self):
        with self.assertRaisesRegex(ValueError, "unsafe or duplicate record name"):
            v.verify_files(self.raw, [{**self.rows[0], "name": "../record.json"}])

    def test_archive_copies(self):
        (self.directory / "summary.json").write_bytes(self.summary)
        (self.directory / "index.json").write_bytes(self.index)
        v.verify_archive(self.directory, self.summary, self.index, self.rows)
        (self.directory / "summary.json").write_bytes(b"modified")
        with self.assertRaisesRegex(ValueError, "archive summary mismatch"):
            v.verify_archive(self.directory, self.summary, self.index, self.rows)


if __name__ == "__main__":
    unittest.main()
