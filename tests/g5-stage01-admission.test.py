#!/usr/bin/env python3
"""G5.3 fixed Stage 01 source and private corpus admission regressions."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "runner/builder"))
import reviewed_inputs as reviewed


class Stage01Admission(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.checkout = Path(os.environ["FORGELAB_G5_STAGE01_CHECKOUT"]).resolve(strict=True)
        cls.target = Path(os.environ["FORGELAB_G3_TARGET_GO"]).resolve(strict=True)
        cls.dependency = Path(os.environ["FORGELAB_G3_X_SYNC_ZIP"]).resolve(strict=True)
        cls.temp = tempfile.TemporaryDirectory(prefix="forgelab-g5-stage01-tests-")
        cls.addClassCleanup(cls.temp.cleanup)
        cls.root = Path(cls.temp.name)
        cls.clone = cls.root / "upstream-copy"
        subprocess.run(["git", "clone", "--quiet", "--no-hardlinks", "--no-checkout",
                        str(cls.checkout), str(cls.clone)], check=True)
        cls.commit = reviewed.source_auditor.SOURCES["stage01"][1]
        subprocess.run(["git", "-C", str(cls.clone), "checkout", "--quiet", "--detach",
                        cls.commit], check=True)

    def test_actual_frozen_corpus_preserves_reviewed_identities(self):
        out = self.root / "corpus"
        result = reviewed.build_corpus(self.target, self.dependency, out, "node", self.checkout)
        self.assertEqual(set(result), {"status", "errgroup-v2", "real-module", "stage01"})
        self.assertEqual({p.name for p in out.iterdir()},
                         {"errgroup-v2", "real-module", "stage01", "solution-edit.go.txt"})
        prior = reviewed.read_record("g4-runtime-core-20261210.json")["candidates"]
        for name in ("errgroup-v2", "real-module"):
            for key in ("manifest_sha256", "artifact_sha256", "base_module_sha256"):
                self.assertEqual(result[name][key], prior[name][key], (name, key))
        stage = result["stage01"]
        expected = reviewed.read_record("g3-module-bundle-20261209.json")["bundles"]["stage01"]
        self.assertEqual(stage, {k: v for k, v in expected.items() if k != "host_reference"})
        self.assertEqual((stage["units"], stage["targets"], stage["checks"]), (3, 1, 2))
        manifest = json.loads((out / "stage01" / "manifest.json").read_bytes())
        self.assertEqual(manifest["editable_files"], [])
        self.assertEqual(manifest["source"]["commit"], self.commit)
        self.assertEqual(stage["registration"], "NOT_RUN")
        self.assertEqual(stage["guest_acceptance"], "NOT_RUN")
        self.assertEqual(stage["publication"], "NOT_AUTHORIZED")
        print("G5_STAGE01_PRIVATE_CORPUS_PASS", json.dumps(stage, sort_keys=True), flush=True)

    def test_inventory_and_exclusions(self):
        files, inventory, ident, evidence = reviewed.admit_stage01(self.checkout)
        self.assertEqual(len(files), 9)
        self.assertEqual({r["path"] for r in inventory["files"] if r["role"] == "source"},
                         {"go.mod", "stages/stage01/kv/store.go", "stages/stage01/kv/store_test.go"})
        self.assertEqual(len([r for r in inventory["files"] if r["role"] == "excluded"]), 6)
        self.assertEqual(ident["editable_files"], [])
        self.assertEqual(ident["origin_evidence_sha256"], reviewed.bundle.sha(evidence))

    def test_wrong_commit_rejected(self):
        out = self.root / "wrong"
        with self.assertRaisesRegex(ValueError, "commit mismatch"):
            reviewed.build_stage01(ROOT, self.target, out)
        self.assertFalse(out.exists())

    def test_dirty_checkout_and_extra_file_rejected(self):
        out = self.root / "bad"
        path = self.clone / "stages/stage01/kv/store.go"
        original = path.read_bytes()
        try:
            path.write_bytes(original + b"\n// drift\n")
            with self.assertRaisesRegex(ValueError, "checkout has tracked"):
                reviewed.build_stage01(self.clone, self.target, out)
            self.assertFalse(out.exists())
        finally:
            path.write_bytes(original)
        extra = self.clone / "unexpected.go"
        try:
            extra.write_text("package unexpected\n")
            with self.assertRaisesRegex(ValueError, "checkout has tracked"):
                reviewed.build_stage01(self.clone, self.target, out)
            self.assertFalse(out.exists())
        finally:
            extra.unlink()
        reviewed.admit_stage01(self.clone)

    def test_later_mit_license_is_bound_separately_from_frozen_source(self):
        record = reviewed.read_record("g5-stage01-admission-20261212.json")
        license_record = record["license"]
        raw = (ROOT / "docs/audits/g5-stage01-go-sqldb-license.txt").read_bytes()
        self.assertEqual(license_record["commit"], "513ba4eabf2f3bbb0b99dc6cb06b5091a1da0afe")
        self.assertEqual(license_record["parent_commit"], "7196d7fdfe513368f12ff87266100bc4945d2f73")
        self.assertEqual(len(raw), license_record["bytes"])
        self.assertEqual(reviewed.bundle.sha(raw), license_record["sha256"])
        blob = hashlib.sha1(b"blob " + str(len(raw)).encode("ascii") + b"\0" + raw).hexdigest()
        self.assertEqual(blob, license_record["git_blob"])
        self.assertFalse(any(row["path"] == "LICENSE" for row in
                             json.loads((ROOT / "docs/audits/g2-inventory-20261209/stage01.json").read_bytes())["files"]))
        self.assertTrue(license_record["included_separately_from_frozen_module_artifact"])

    def test_output_cannot_modify_source_or_replace_existing_directory(self):
        for path in (self.clone / "candidate", ROOT / "candidate"):
            with self.assertRaisesRegex(ValueError, "outside both repositories"):
                reviewed.build_stage01(self.clone, self.target, path)
            self.assertFalse(path.exists())
        existing = self.root / "existing"
        existing.mkdir()
        with self.assertRaisesRegex(ValueError, "output exists"):
            reviewed.build_stage01(self.checkout, self.target, existing)
        self.assertEqual(list(existing.iterdir()), [])


if __name__ == "__main__":
    unittest.main(verbosity=2)
