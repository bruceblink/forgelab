#!/usr/bin/env python3
"""Scoped tests for declaration-driven dependency acquisition (no registration)."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "runner/builder"))
import dependency_acquisition as acquisition
import module_bundle as bundle


class AcquisitionTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="forgelab-dependency-test-")
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.raw = b"fixed archive test bytes"
        self.dep = {"module_path": "golang.org/x/sync", "version": "v0.7.0",
                    "sha256": bundle.sha(self.raw)}
        self.declarations = [{"dependencies": [self.dep]}]
        self.plan = acquisition.dependency_plan(self.declarations)
        self.filename = self.plan[0]["filename"]

    def test_deterministic_union_and_fixed_proxy(self):
        b = {"module_path": "example.com/lib", "version": "v1.2.3",
             "sha256": bundle.sha(b"other")}
        plan = acquisition.dependency_plan(self.declarations + [{"dependencies": [b, self.dep]}])
        self.assertEqual(len(plan), 2)
        self.assertEqual(plan, acquisition.dependency_plan([{"dependencies": [self.dep, b]}]))
        self.assertEqual(self.plan[0]["url"],
                         "https://proxy.golang.org/golang.org/x/sync/@v/v0.7.0.zip")
        self.assertRegex(self.filename, r"^[a-f0-9]{64}\.zip$")

    def test_invalid_conflict_and_duplicate(self):
        for row in ({**self.dep, "module_path": "x/../z"}, {**self.dep, "version": "main"},
                    {**self.dep, "module_path": "x?url=z"}, {**self.dep, "sha256": "bad"},
                    {**self.dep, "url": "https://elsewhere.example/"}):
            with self.assertRaises(ValueError):
                acquisition.dependency_plan([{"dependencies": [row]}])
        with self.assertRaisesRegex(ValueError, "duplicate"):
            acquisition.dependency_plan([{"dependencies": [self.dep, self.dep]}])
        with self.assertRaisesRegex(ValueError, "conflicting"):
            acquisition.dependency_plan(self.declarations +
                [{"dependencies": [{**self.dep, "sha256": "f" * 64}]}])

    def test_exact_local_set_no_network(self):
        cache = self.root / "cache"
        cache.mkdir()
        (cache / self.filename).write_bytes(self.raw)
        out = self.root / "archives"
        with patch.object(acquisition.subprocess, "run") as run:
            actual = acquisition.acquire(self.declarations, out, local_dir=cache)
            run.assert_not_called()
        self.assertEqual(actual, {acquisition.LEGACY_SYNC: out / self.filename})
        self.assertEqual((out / self.filename).read_bytes(), self.raw)
        self.assertEqual((cache / self.filename).read_bytes(), self.raw)

    def test_missing_extra_corrupt_symlink_no_partial_output(self):
        cache = self.root / "cache"
        cache.mkdir()
        out = self.root / "archives"
        with self.assertRaisesRegex(ValueError, "missing/extra"):
            acquisition.acquire(self.declarations, out, local_dir=cache)
        self.assertFalse(out.exists())
        (cache / self.filename).write_bytes(b"wrong")
        with self.assertRaisesRegex(ValueError, "digest mismatch"):
            acquisition.acquire(self.declarations, out, local_dir=cache)
        self.assertFalse(out.exists())
        (cache / self.filename).write_bytes(self.raw)
        (cache / "extra.zip").write_bytes(self.raw)
        with self.assertRaisesRegex(ValueError, "missing/extra"):
            acquisition.acquire(self.declarations, out, local_dir=cache)
        (cache / "extra.zip").unlink()
        external = self.root / "external.zip"
        external.write_bytes(self.raw)
        (cache / self.filename).unlink()
        (cache / self.filename).symlink_to(external)
        with self.assertRaisesRegex(ValueError, "invalid dependency archive"):
            acquisition.acquire(self.declarations, out, local_dir=cache)
        self.assertFalse(out.exists())

    def test_override_output_isolation_and_mixed_overrides(self):
        cache = self.root / "cache"
        cache.mkdir()
        (cache / self.filename).write_bytes(self.raw)
        with self.assertRaisesRegex(ValueError, "outside override directory"):
            acquisition.acquire(self.declarations, cache / "out", local_dir=cache)
        with self.assertRaisesRegex(ValueError, "mixed dependency overrides"):
            acquisition.acquire(self.declarations, self.root / "out",
                                local_dir=cache, legacy_sync=cache / self.filename)
        self.assertEqual({p.name for p in cache.iterdir()}, {self.filename})

    def test_download_policy_and_atomic_failure(self):
        out = self.root / "archives"
        calls = []
        def good(url, destination):
            calls.append(url)
            destination.write_bytes(self.raw)
        actual = acquisition.acquire(self.declarations, out, download=good)
        self.assertEqual(calls, [self.plan[0]["url"]])
        self.assertEqual(actual[acquisition.LEGACY_SYNC].read_bytes(), self.raw)
        bad_out = self.root / "bad"
        with self.assertRaisesRegex(ValueError, "digest mismatch"):
            acquisition.acquire(self.declarations, bad_out,
                                download=lambda u, p: p.write_bytes(b"wrong"))
        self.assertFalse(bad_out.exists())
        with patch.object(acquisition.subprocess, "run") as run:
            acquisition._download(self.plan[0]["url"], self.root / "download.zip")
            argv = run.call_args.args[0]
            self.assertEqual(argv[:2], ["curl", "--disable"])
            self.assertEqual(argv[argv.index("--proto") + 1], "=https")
            self.assertEqual(argv[argv.index("--proto-redir") + 1], "=https")
            self.assertEqual(argv[-2:], ["--", self.plan[0]["url"]])
            self.assertTrue(run.call_args.kwargs["check"])

    def test_consumer_revalidates_complete_archive_set(self):
        archive = self.root / "sync.zip"
        archive.write_bytes(self.raw)
        out = self.root / "archives"
        actual = acquisition.acquire(self.declarations, out, legacy_sync=archive)
        self.assertEqual(acquisition.verified_archive_set(self.declarations, out), actual)
        (out / self.filename).write_bytes(b"changed")
        with self.assertRaisesRegex(ValueError, "digest mismatch"):
            acquisition.verified_archive_set(self.declarations, out)
        (out / self.filename).write_bytes(self.raw)
        (out / "extra.zip").write_bytes(self.raw)
        with self.assertRaisesRegex(ValueError, "missing/extra"):
            acquisition.verified_archive_set(self.declarations, out)

    def test_product_cli_preserves_legacy_and_uses_declared_map(self):
        from reviewed_inputs import main
        from unittest.mock import patch
        import reviewed_inputs as reviewed
        archive = self.root / "sync.zip"
        archive.write_bytes(self.raw)
        directory = self.root / "archives"
        actual = acquisition.acquire(self.declarations, directory, legacy_sync=archive)
        target = self.root / "go.tar.gz"
        out = self.root / "corpus"
        with patch.object(reviewed, "reviewed_sources", return_value={"sample": self.declarations[0]}), \
             patch.object(reviewed, "build_product_corpus", return_value={"status": "test"}) as build, \
             patch.object(sys, "argv", ["reviewed_inputs.py", str(target), str(out),
                                        "--product", "--dependency-archives", str(directory)]):
            self.assertEqual(main(), 0)
            build.assert_called_once_with(target, None, out, "node", dependency_archives=actual)
        with patch.object(reviewed, "build_product_corpus", return_value={"status": "test"}) as build, \
             patch.object(sys, "argv", ["reviewed_inputs.py", str(target), str(archive), str(out),
                                        "--product"]):
            self.assertEqual(main(), 0)
            build.assert_called_once_with(target, archive, out, "node")

    def test_legacy_and_empty_and_existing_output(self):
        archive = self.root / "sync.zip"
        archive.write_bytes(self.raw)
        out = self.root / "archives"
        with patch.object(acquisition.subprocess, "run") as run:
            actual = acquisition.acquire(self.declarations, out, legacy_sync=archive)
            run.assert_not_called()
        self.assertEqual(actual[acquisition.LEGACY_SYNC].read_bytes(), self.raw)
        with self.assertRaisesRegex(ValueError, "output exists"):
            acquisition.acquire(self.declarations, out, legacy_sync=archive)
        with self.assertRaisesRegex(ValueError, "undeclared legacy"):
            acquisition.acquire([], self.root / "bad", legacy_sync=archive)
        self.assertEqual(acquisition.acquire([], self.root / "empty"), {})


if __name__ == "__main__":
    unittest.main(verbosity=2)
