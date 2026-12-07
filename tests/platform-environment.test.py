"""Tests for configuration/identity freezing, not Guest acceptance."""
import copy
import importlib.util
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "platform_environment", ROOT / "scripts/check-platform-environment.py")
env = importlib.util.module_from_spec(spec)
spec.loader.exec_module(env)

FILES = [
    env.LOCK, "runner/contract/schema/manifest.schema.json",
    "runner/contract/schema/request.schema.json",
    "runner/contract/tools/requirements-g1.txt", "web/package.json",
    "web/pnpm-lock.yaml", "web/pnpm-workspace.yaml",
    "scripts/build-browser-assets.sh", "scripts/build-go-lab.sh",
    ".github/workflows/ci.yml", ".github/workflows/browser-runtime.yml",
    "tests/run-offline-regression.sh",
]


class FreezeTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        for name in FILES:
            target = self.root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / name, target)

    def replace(self, path, old, new):
        p = self.root / path
        text = p.read_text()
        self.assertIn(old, text)
        p.write_text(text.replace(old, new, 1))

    def update_json(self, path, update):
        p = self.root / path
        data = json.loads(p.read_text())
        update(data)
        p.write_text(json.dumps(data, indent=2) + "\n")

    def assert_drift(self, label):
        with self.assertRaisesRegex(env.Drift, label):
            env.verify_static(self.root)

    def test_frozen_repository(self):
        env.verify_static(self.root)

    def test_reject_kernel_drift(self):
        p = "scripts/build-browser-assets.sh"
        value = env.read_json(self.root / env.LOCK)["runtime"]["kernel_sha256"]
        self.replace(p, value, "0" * 64)
        self.assert_drift("kernel_sha")

    def test_reject_go_archive_drift(self):
        p = "scripts/build-go-lab.sh"
        value = env.read_json(self.root / env.LOCK)["runtime"]["go_distribution_sha256"]
        self.replace(p, value, "0" * 64)
        self.assert_drift("Go builder digest")

    def test_reject_guest_arch_drift(self):
        self.replace("scripts/build-browser-assets.sh", "GOARCH=arm64", "GOARCH=amd64")
        self.assert_drift("GOARCH")

    def test_reject_memory_budget_drift(self):
        self.update_json("runner/contract/schema/manifest.schema.json",
                         lambda x: x["$defs"]["limits"]["properties"]["memory_mib"].update(const=1024))
        self.assert_drift("memory_mib")

    def test_reject_node_version_drift(self):
        self.replace(".github/workflows/ci.yml", 'node-version: "24.22.3"', 'node-version: "24"')
        self.assert_drift("Node pin drift")

    def test_reject_pnpm_lock_drift(self):
        p = self.root / "web/pnpm-lock.yaml"
        p.write_bytes(p.read_bytes() + b"\n# drift\n")
        self.assert_drift("pnpm-lock")

    def test_reject_new_platform_dependency(self):
        self.update_json("web/package.json",
                         lambda x: x["dependencies"].update(unreviewed="1.0.0"))
        self.assert_drift("package definition")

    def test_allow_build_command_migration(self):
        self.update_json("web/package.json",
                         lambda x: x["scripts"].update(test="node --test"))
        env.verify_static(self.root)

    def test_base_lock_cannot_be_rewritten(self):
        def git(*args):
            return subprocess.check_output(["git", *args], cwd=self.root, stderr=subprocess.STDOUT,
                                           text=True).strip()
        git("init", "-q")
        git("config", "user.name", "Freeze test")
        git("config", "user.email", "freeze-test@example.invalid")
        git("add", env.LOCK)
        git("commit", "-qm", "Initial lock")
        base = git("rev-parse", "HEAD")
        lock = env.verify_static(self.root)
        env.verify_base(self.root, lock, base)
        # Simulate a coherent lock rewrite with unchanged actual constants.
        self.update_json(env.LOCK, lambda x: x.update(environment_id="unexpected"))
        changed = env.verify_static(self.root)
        with self.assertRaisesRegex(env.Drift, "immutable environment lock"):
            env.verify_base(self.root, changed, base)

    def test_reject_unknown_initial_base(self):
        def git(*args):
            return subprocess.check_output(["git", *args], cwd=self.root, stderr=subprocess.STDOUT,
                                           text=True).strip()
        git("init", "-q")
        git("config", "user.name", "Freeze test")
        git("config", "user.email", "freeze-test@example.invalid")
        git("commit", "--allow-empty", "-qm", "Unknown base")
        lock = env.verify_static(self.root)
        with self.assertRaisesRegex(env.Drift, "initial freeze base"):
            env.verify_base(self.root, lock, git("rev-parse", "HEAD"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
