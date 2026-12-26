#!/usr/bin/env python3
"""Actual small Git repositories exercise inventory/path policy, not Guest."""
import importlib.util
from pathlib import Path
import subprocess
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts/check-core-inventory.py"
SPEC = importlib.util.spec_from_file_location("core_inventory", SCRIPT)
core = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(core)


class CoreInventory(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.git("init", "-q")
        self.git("config", "user.name", "Synthetic test")
        self.git("config", "user.email", "synthetic@example.invalid")
        self.git("config", "core.filemode", "true")
        for path in ("runner/contract/contract.md", "scripts/check.py", "README.md",
                     "experiments/product-registry.json", "experiments/go-lab/go.mod",
                     "docs/audits/old-receipt.json", "research/demo/README.md"):
            self.write(path, "original\n")
        self.git("add", ".")
        self.rebuild_manifest()
        self.base = self.commit()

    def git(self, *args):
        return core.git(self.root, *args).strip().decode()

    def write(self, path, text):
        file = self.root / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text)

    def rebuild_manifest(self):
        file = self.root / core.MANIFEST
        file.write_bytes(core.encode(core.inventory(self.root, core.tracked(self.root))))

    def commit(self):
        self.git("add", "-A")
        self.git("commit", "-qm", "synthetic")
        return self.git("rev-parse", "HEAD")

    def expect_rejected(self, detail):
        with self.assertRaisesRegex(core.Rejected, detail):
            core.verify(self.root, self.base)

    def test_inventory_is_complete_and_deterministic(self):
        result = core.verify(self.root, self.base)
        self.assertEqual(result["files"], 2)
        self.assertEqual(result["scope"], "unchanged")
        self.assertEqual(result, core.verify(self.root, self.base))

    def test_experiment_and_append_only_evidence(self):
        self.write("experiments/go-new/go.mod", "module new\n")
        self.write("experiments/product-registry.json", "new declaration\n")
        self.write("docs/audits/go-new-receipt.json", "new evidence\n")
        self.commit()
        self.assertEqual(core.verify(self.root, self.base)["scope"], "experiment")

    def test_documentation_only(self):
        self.write("README.md", "new text\n")
        self.commit()
        self.assertEqual(core.verify(self.root, self.base)["scope"], "documentation")

    def test_research_only(self):
        self.write("research/demo/new.md", "research only\n")
        self.commit()
        self.assertEqual(core.verify(self.root, self.base)["scope"], "research")

    def test_core_byte_drift(self):
        self.write("scripts/check.py", "changed\n")
        self.commit()
        self.expect_rejected("SHA-256 drift")

    def test_added_unknown_core_path(self):
        self.write("new-executable.sh", "changed\n")
        self.commit()
        self.expect_rejected("SHA-256 drift")

    def test_deleted_core_path(self):
        (self.root / "scripts/check.py").unlink()
        self.commit()
        self.expect_rejected("SHA-256 drift")

    def test_core_mode_drift(self):
        (self.root / "scripts/check.py").chmod(0o755)
        self.commit()
        self.expect_rejected("SHA-256 drift")

    def test_manifest_regeneration_is_not_maintenance_approval(self):
        self.write("scripts/check.py", "changed\n")
        self.git("add", ".")
        self.rebuild_manifest()
        self.commit()
        self.expect_rejected("independent reviewed transition")

    def test_old_evidence_mutation(self):
        self.write("docs/audits/old-receipt.json", "changed\n")
        self.commit()
        self.expect_rejected("append-only")

    def test_old_evidence_deletion(self):
        (self.root / "docs/audits/old-receipt.json").unlink()
        self.commit()
        self.expect_rejected("append-only")

    def test_mixed_research_and_experiment(self):
        self.write("research/demo/README.md", "new\n")
        self.write("experiments/go-lab/go.mod", "new\n")
        self.commit()
        self.expect_rejected("mixed change scopes")

    def test_declaration_removed(self):
        (self.root / "experiments/product-registry.json").unlink()
        self.commit()
        self.expect_rejected("shared declaration must remain present")

    def test_symlink_in_experiment_rejected(self):
        (self.root / "experiments/go-lab/link").symlink_to("../../scripts/check.py")
        self.commit()
        self.expect_rejected("non-regular tracked mode")

    def test_invalid_base(self):
        with self.assertRaisesRegex(core.Rejected, "invalid base commit"):
            core.verify(self.root, "HEAD")


if __name__ == "__main__":
    unittest.main()
