#!/usr/bin/env python3
"""Offline unit regression for the G2 errgroup source-only migration."""
import copy
import importlib.util
from pathlib import Path
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("errgroup_input", ROOT / "scripts/verify-g2-errgroup-input.py")
migration = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(migration)


class ErrgroupInputTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.origin = migration.origin(ROOT)

    def test_original_tree_is_fully_mapped(self):
        self.assertEqual(len(self.origin), 16)
        self.assertEqual({r["origin"] for r in migration.source_map()}, set(self.origin))

    def test_original_support_and_vendor_bytes_unchanged(self):
        files, _ = migration.derive(self.origin)
        for path in migration.COPIES:
            self.assertEqual(files[path], self.origin[path]["data"], path)
        self.assertEqual(len(files), 12)

    def test_one_edit_and_one_shared_acceptance_wrapper(self):
        files, solution = migration.derive(self.origin)
        self.assertEqual(files[migration.EDITABLE], migration.pure_library(self.origin["starter/main.go"]["data"]))
        self.assertEqual(solution, migration.pure_library(self.origin["solution/main.go"]["data"]))
        self.assertEqual(files["taskgroup/run_test.go"], migration.pure_library(self.origin["solution/main_test.go"]["data"]))
        self.assertIn(b'import _ "golang.org/x/sync/errgroup"', files["taskgroup/dependencies.go"])
        self.assertFalse(any(p.startswith(("starter/", "solution/")) for p in files))

    def test_missing_original_vendor_file_blocks(self):
        origin = copy.deepcopy(self.origin)
        del origin[migration.VENDOR[0]]
        with self.assertRaisesRegex(migration.InputError, "incomplete original input"):
            migration.derive(origin)

    def test_changed_test_wrapper_blocks(self):
        origin = copy.deepcopy(self.origin)
        origin["starter/main_test.go"]["data"] += b"// different test behavior\n"
        with self.assertRaisesRegex(migration.InputError, "acceptance wrappers differ"):
            migration.derive(origin)

    def test_package_and_module_identity_drift_block(self):
        origin = copy.deepcopy(self.origin)
        origin["go.mod"]["data"] += b"\n// drift\n"
        with self.assertRaisesRegex(migration.InputError, "module identity"):
            migration.derive(origin)
        with self.assertRaisesRegex(migration.InputError, "package declaration"):
            migration.pure_library(b"package different\n")

    def test_materialization_isolated_and_no_overwrite(self):
        files, edit = migration.derive(self.origin)
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / "candidate"
            module = migration.write_candidate(dest, files, edit)
            self.assertEqual((dest / "solution-edit.go.txt").read_bytes(), edit)
            self.assertEqual((module / migration.EDITABLE).read_bytes(), files[migration.EDITABLE])
            self.assertEqual({p.relative_to(module).as_posix() for p in module.rglob("*") if p.is_file()}, set(files))
            with self.assertRaises(FileExistsError):
                migration.write_candidate(dest, files, edit)
        with self.assertRaisesRegex(migration.InputError, "outside the repository"):
            migration.write_candidate(ROOT / "forbidden-candidate", files, edit)


if __name__ == "__main__":
    unittest.main(verbosity=2)
