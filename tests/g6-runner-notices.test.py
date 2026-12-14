#!/usr/bin/env python3
"""Actual immutable archive extraction and closed notice set tests."""
import copy
import importlib.util
import os
from pathlib import Path
import sys
import tempfile
import unittest
import zipfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "runner/builder"))
import module_bundle as bundle
from dependency_acquisition import LEGACY_SYNC

spec = importlib.util.spec_from_file_location("install_runner_assets", ROOT / "scripts/install-runner-assets.py")
installer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(installer)


class RunnerNoticeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.go = Path(os.environ["FORGELAB_G3_TARGET_GO"])
        cls.sync = Path(os.environ["FORGELAB_G3_X_SYNC_ZIP"])
        cls.plan = installer.load_notice_plan()

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="forgelab-runner-notice-test-")
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.archives = {LEGACY_SYNC: self.sync}

    def test_real_archives_preserve_exact_notice_set(self):
        dest = self.root / "notices"
        installer.extract_notices(self.go, self.archives, dest, self.plan)
        actual = {p.name: bundle.sha(p.read_bytes()) for p in dest.iterdir()}
        self.assertEqual(actual, self.plan["expected"])
        self.assertEqual(len(actual), 5)
        self.assertEqual((dest / "SQLDB-LICENSE").read_bytes(),
                         (ROOT / "docs/audits/g5-stage01-go-sqldb-license.txt").read_bytes())
        print("G6_RUNNER_NOTICES_PASS", sorted(actual), flush=True)

    def test_missing_extra_archives_fail_before_output(self):
        for archives in ({}, {**self.archives, ("example.com/extra", "v1.0.0"): self.sync}):
            dest = self.root / "notices"
            with self.assertRaisesRegex(ValueError, "missing/extra"):
                installer.extract_notices(self.go, archives, dest, self.plan)
            self.assertFalse(dest.exists())

    def test_bad_notice_digest_fails_before_output(self):
        plan = copy.deepcopy(self.plan)
        plan["go"]["notices"][0]["sha256"] = "0" * 64
        dest = self.root / "notices"
        with self.assertRaisesRegex(ValueError, "runner notice bytes mismatch"):
            installer.extract_notices(self.go, self.archives, dest, plan)
        self.assertFalse(dest.exists())

    def test_corrupted_dependency_archive_fails_before_output(self):
        bad = self.root / "bad.zip"
        raw = bytearray(self.sync.read_bytes())
        raw[0] ^= 1
        bad.write_bytes(raw)
        dest = self.root / "notices"
        with self.assertRaisesRegex(ValueError, "dependency notice archive drift"):
            installer.extract_notices(self.go, {LEGACY_SYNC: bad}, dest, self.plan)
        self.assertFalse(dest.exists())

    def test_second_dependency_uses_generic_extraction(self):
        # Synthetic source archive is test-only; not a new reviewed product module.
        archive = self.root / "new.zip"
        key = ("example.com/new", "v1.0.0")
        license_bytes = b"test-only synthetic license bytes\n"
        prefix = key[0] + "@" + key[1] + "/"
        with zipfile.ZipFile(archive, "w") as z:
            z.writestr(prefix + "go.mod", b"module example.com/new\n\ngo 1.27\n")
            z.writestr(prefix + "LICENSE", license_bytes)
        plan = copy.deepcopy(self.plan)
        plan["dependencies"].append(dict(module_path=key[0], version=key[1],
            sha256=bundle.sha(archive.read_bytes()), bytes=archive.stat().st_size,
            notices=[dict(name="NEW-LICENSE", member="LICENSE", sha256=bundle.sha(license_bytes))]))
        plan["expected"]["NEW-LICENSE"] = bundle.sha(license_bytes)
        dest = self.root / "notices"
        installer.extract_notices(self.go, {**self.archives, key: archive}, dest, plan)
        self.assertEqual((dest / "NEW-LICENSE").read_bytes(), license_bytes)
        self.assertEqual({p.name for p in dest.iterdir()}, set(plan["expected"]))


if __name__ == "__main__":
    unittest.main(verbosity=2)
