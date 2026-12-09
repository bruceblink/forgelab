#!/usr/bin/env python3
"""Focused offline regression tests for the G2 provenance auditor."""
import importlib.util
import subprocess
import sys
import tempfile
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("inventory", ROOT / "scripts/audit-g2-source-inventory.py")
audit = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(audit)


class InventoryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()
        self.git("init", "-q")
        self.git("config", "user.name", "Inventory test")
        self.git("config", "user.email", "inventory@example.invalid")
        self.git("config", "core.filemode", "true")
        (self.root / "go.mod").write_text("module " + audit.MODULE + "\n\ngo 1.27\n")
        (self.root / "lib.go").write_text("package example\n")
        (self.root / "lib_test.go").write_text("package example\n")
        self.git("add", ".")
        self.git("commit", "-qm", "fixed synthetic source")
        self.commit = self.git("rev-parse", "HEAD").strip()
        self.tree = self.git("rev-parse", "HEAD^{tree}").strip()

    def git(self, *args):
        return subprocess.check_output(["git", "-C", str(self.root), *args], text=True)

    def records(self):
        return audit.inventory(self.root, self.commit, self.tree)

    def metadata(self):
        return {"Dir": str(self.root), "Name": "example",
                "ImportPath": audit.MODULE, "Module": {"Main": True, "Path": audit.MODULE},
                "GoFiles": ["lib.go"], "TestGoFiles": ["lib_test.go"]}

    def test_fixed_regular_bytes_and_classification(self):
        files = self.records()
        self.assertEqual(set(files), {"go.mod", "lib.go", "lib_test.go"})
        self.assertEqual(files["lib.go"]["sha256"], audit.sha(b"package example\n"))
        # This synthetic root package has no nested directory.
        audit.classify(self.root, files, [self.metadata()])
        self.assertEqual(files["lib.go"]["role"], "go-source")
        self.assertEqual(files["lib_test.go"]["role"], "internal-test")
        self.assertEqual(files["go.mod"]["role"], "module-metadata")

    def test_wrong_commit_and_tree(self):
        for commit, tree in [("0"*40, self.tree), (self.commit, "0"*40)]:
            with self.subTest(commit=commit, tree=tree), self.assertRaises(audit.AuditError):
                audit.inventory(self.root, commit, tree)

    def test_dirty_tracked_file(self):
        (self.root / "lib.go").write_text("package changed\n")
        with self.assertRaises(audit.AuditError):
            self.records()

    def test_ignored_go_file_is_not_a_clean_input(self):
        exclude = self.root / ".git/info/exclude"
        with exclude.open("a") as f:
            f.write("\nextra.go\n")
        (self.root / "extra.go").write_text("package example\n")
        self.assertEqual(self.git("status", "--porcelain"), "")
        with self.assertRaisesRegex(audit.AuditError, "ignored changes"):
            self.records()

    def test_assume_unchanged_cannot_hide_bytes(self):
        self.git("update-index", "--assume-unchanged", "lib.go")
        (self.root / "lib.go").write_text("package changed\n")
        with self.assertRaisesRegex(audit.AuditError, "blob bytes differ"):
            self.records()

    def tree_cli(self, *args):
        return subprocess.run([sys.executable, "-B", str(ROOT / "scripts/audit-g2-source-inventory.py"),
                               "tree-only", str(self.root), *args], capture_output=True, text=True,
                              timeout=20)

    def test_tree_only_cli_fixed_identity(self):
        p = self.tree_cli("--commit", self.commit, "--tree", self.tree)
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertIn("FIXED GIT TREE PASS: 3 tracked regular files", p.stdout)

    def test_tree_only_cli_requires_full_identity(self):
        for args in ([], ["--commit", self.commit], ["--commit", "HEAD", "--tree", self.tree]):
            p = self.tree_cli(*args)
            self.assertNotEqual(p.returncode, 0)
            self.assertIn("tree-only requires full commit and tree SHA", p.stderr)

    def test_tree_only_cli_rejects_hidden_mutation(self):
        self.git("update-index", "--assume-unchanged", "lib.go")
        (self.root / "lib.go").write_text("package changed\n")
        self.assertEqual(self.git("status", "--porcelain"), "")
        p = self.tree_cli("--commit", self.commit, "--tree", self.tree)
        self.assertNotEqual(p.returncode, 0)
        self.assertIn("blob bytes differ", p.stderr)

    def test_tree_only_cli_rejects_ignored_extra_source(self):
        with (self.root / ".git/info/exclude").open("a") as f:
            f.write("\nextra.go\n")
        (self.root / "extra.go").write_text("package example\n")
        self.assertEqual(self.git("status", "--porcelain"), "")
        p = self.tree_cli("--commit", self.commit, "--tree", self.tree)
        self.assertNotEqual(p.returncode, 0)
        self.assertIn("ignored changes", p.stderr)

    def test_stage_mode_does_not_accept_identity_override(self):
        p = subprocess.run([sys.executable, "-B", str(ROOT / "scripts/audit-g2-source-inventory.py"),
                            "stage01", str(self.root), "--commit", self.commit, "--tree", self.tree],
                           capture_output=True, text=True, timeout=20)
        self.assertNotEqual(p.returncode, 0)
        self.assertIn("overrides prohibited", p.stderr)

    def test_unclassified_go_never_disappears(self):
        row = self.metadata()
        row["TestGoFiles"] = []
        with self.assertRaisesRegex(audit.AuditError, "unclassified tracked file: lib_test.go"):
            audit.classify(self.root, self.records(), [row])

    def test_new_constraint_exclusion_requires_review(self):
        row = self.metadata()
        row["TestGoFiles"] = []
        row["IgnoredGoFiles"] = ["lib_test.go"]
        with self.assertRaisesRegex(audit.AuditError, "unreviewed Go constraint exclusion"):
            audit.classify(self.root, self.records(), [row])

    def test_command_and_unsupported_features_block(self):
        for field, value in [("Name", "main"), ("CgoFiles", ["lib.go"]), ("EmbedFiles", ["lib.go"])]:
            row = self.metadata()
            row[field] = value
            with self.subTest(field=field), self.assertRaises(audit.AuditError):
                audit.classify(self.root, self.records(), [row])

    def test_duplicate_classification_and_missing_file_block(self):
        row = self.metadata()
        row["TestGoFiles"] = ["lib.go"]
        with self.assertRaisesRegex(audit.AuditError, "multiply classified"):
            audit.classify(self.root, self.records(), [row])
        row = self.metadata()
        row["GoFiles"] = ["absent.go"]
        with self.assertRaisesRegex(audit.AuditError, "absent from fixed tree"):
            audit.classify(self.root, self.records(), [row])

    def test_missing_or_wrong_variant_files_block(self):
        name = audit.MODULE
        packages = [{"import_path": name, "name": "example", "GoFiles": ["lib.go"],
                     "TestGoFiles": ["lib_test.go"], "XTestGoFiles": []}]
        variants = [
            {"import_path": name, "name": "example", "for_test": "",
             "generated_testmain": False, "files": ["lib.go"], "imports": []},
            {"import_path": name + " [" + name + ".test]", "name": "example",
             "for_test": name, "generated_testmain": False,
             "files": ["lib.go", "lib_test.go"], "imports": ["testing"]},
            {"import_path": name + ".test", "name": "main", "for_test": "",
             "generated_testmain": True, "files": [], "imports": ["testing"]},
        ]
        audit.verify_variants(packages, variants, {"testing"})
        with self.assertRaisesRegex(audit.AuditError, "variant set mismatch"):
            audit.verify_variants(packages, variants[:-1], {"testing"})
        variants[1]["files"] = ["lib.go"]
        with self.assertRaisesRegex(audit.AuditError, "variant file/identity mismatch"):
            audit.verify_variants(packages, variants, {"testing"})
        variants[1]["files"] = ["lib.go", "lib_test.go"]
        variants[1]["imports"].append("unbound")
        with self.assertRaisesRegex(audit.AuditError, "unbound import"):
            audit.verify_variants(packages, variants, {"testing"})

    def test_path_constraints(self):
        for path in ("../bad.go", "/bad.go", "x//bad.go", "x/./bad.go", "x./bad.go", "x\\bad.go", "非ASCII.go"):
            with self.subTest(path=path), self.assertRaises(audit.AuditError):
                audit.safe_path(path)

    def test_symlink_not_a_regular_git_input(self):
        (self.root / "alias.go").symlink_to("lib.go")
        self.git("add", "alias.go")
        self.git("commit", "-qm", "unsupported symlink")
        commit = self.git("rev-parse", "HEAD").strip()
        tree = self.git("rev-parse", "HEAD^{tree}").strip()
        with self.assertRaisesRegex(audit.AuditError, "nonregular tree entry"):
            audit.inventory(self.root, commit, tree)


if __name__ == "__main__":
    unittest.main(verbosity=2)
