#!/usr/bin/env python3
"""G5.4 private Stage 05 source admission through the common Module Builder."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "runner/builder"))
import reviewed_inputs as reviewed


class Stage05Admission(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.stage01 = Path(os.environ["FORGELAB_G5_STAGE01_CHECKOUT"]).resolve(strict=True)
        cls.stage05 = Path(os.environ["FORGELAB_G5_STAGE05_CHECKOUT"]).resolve(strict=True)
        cls.target = Path(os.environ["FORGELAB_G3_TARGET_GO"]).resolve(strict=True)
        cls.dependency = Path(os.environ["FORGELAB_G3_X_SYNC_ZIP"]).resolve(strict=True)
        cls.temp = tempfile.TemporaryDirectory(prefix="forgelab-g5-stage05-tests-")
        cls.addClassCleanup(cls.temp.cleanup)
        cls.root = Path(cls.temp.name)
        cls.clone = cls.root / "upstream-copy"
        subprocess.run(["git", "clone", "--quiet", "--no-hardlinks", "--no-checkout",
                        str(cls.stage05), str(cls.clone)], check=True)
        cls.tag, cls.commit, cls.tree, _ = reviewed.source_auditor.SOURCES["stage05"]
        subprocess.run(["git", "-C", str(cls.clone), "checkout", "--quiet", "--detach",
                        cls.commit], check=True)

    def test_five_candidate_corpus_preserves_all_reviewed_identities(self):
        out = self.root / "corpus"
        result = reviewed.build_product_corpus(self.target, self.dependency, out, "node")
        names = {"errgroup-v2", "real-module", "stage01", "stage05", "sample-summary-v2"}
        self.assertEqual(set(result), names | {"status"})
        self.assertEqual({p.name for p in out.iterdir()}, names | {"solution-edit.go.txt"})
        prior = reviewed.read_record("g4-runtime-core-20261210.json")["candidates"]
        for name in ("errgroup-v2", "real-module"):
            for key in ("manifest_sha256", "artifact_sha256", "base_module_sha256"):
                self.assertEqual(result[name][key], prior[name][key], (name, key))
        fixed = reviewed.read_record("g3-module-bundle-20261209.json")["bundles"]
        for name in ("stage01", "stage05"):
            self.assertEqual(result[name], {k: v for k, v in fixed[name].items() if k != "host_reference"})
        sample = result["sample-summary-v2"]
        self.assertEqual(sample, reviewed.read_record("g6-sample-summary-private-candidates-20261225.json")["candidates"]["v2"])
        stage = result["stage05"]
        self.assertEqual((stage["packages"], stage["units"], stage["targets"], stage["checks"]),
                         (7, 21, 7, 47))
        manifest = json.loads((out / "stage05" / "manifest.json").read_bytes())
        self.assertEqual(manifest["editable_files"], [])
        self.assertEqual(manifest["source"]["repository"], "bruceblink/go-sqldb")
        self.assertEqual(manifest["source"]["stage_tag"], self.tag)
        self.assertEqual(manifest["source"]["commit"], self.commit)
        self.assertEqual(manifest["source"]["tree"], self.tree)
        self.assertFalse(any("history_check.go" in row["path"] for row in manifest["files"]))
        self.assertEqual(stage["registration"], "NOT_RUN")
        self.assertEqual(stage["guest_acceptance"], "NOT_RUN")
        self.assertEqual(stage["publication"], "NOT_AUTHORIZED")
        print("G5_STAGE05_PRIVATE_CORPUS_PASS", json.dumps(stage, sort_keys=True), flush=True)

    def test_product_source_selection_and_overrides(self):
        sources = reviewed.reviewed_database_sources()
        self.assertEqual(list(sources), ["stage01", "stage05"])
        for stage, entry in sources.items():
            tag, commit, tree, _ = reviewed.source_auditor.SOURCES[stage]
            self.assertEqual(entry["source"], dict(repository="bruceblink/go-sqldb",
                                                    stage_tag=tag, commit=commit, tree=tree))
        # Local checkout overrides must not trigger fetch or mutate their trees.
        with patch.object(reviewed, "reviewed_database_sources", return_value=sources), \
                patch.object(reviewed.subprocess, "run") as git:
            actual = reviewed.fetch_database_checkouts(self.root / "unused")
            git.assert_not_called()
        self.assertEqual(actual, {"stage01": self.stage01, "stage05": self.stage05})
        self.assertFalse((self.root / "unused").exists())

    def test_fetch_commands_pin_reviewed_commit(self):
        sources = reviewed.reviewed_database_sources()
        with patch.dict(os.environ, {"FORGELAB_G5_STAGE01_CHECKOUT": "",
                                     "FORGELAB_G5_STAGE05_CHECKOUT": ""}), \
                patch.object(reviewed, "reviewed_database_sources", return_value=sources), \
                patch.object(reviewed.subprocess, "run") as git:
            paths = reviewed.fetch_database_checkouts(self.root)
        self.assertEqual(list(paths), list(sources))
        self.assertEqual(git.call_count, 3 * len(sources))
        for i, (stage, entry) in enumerate(sources.items()):
            argv = git.call_args_list[3 * i + 1].args[0]
            self.assertEqual(argv, ["git", "-C", str(self.root / stage), "fetch",
                                   "--quiet", "--no-tags", "--depth=1",
                                   "https://github.com/bruceblink/go-sqldb.git",
                                   entry["source"]["commit"]])

    def test_product_checkout_set_must_match_reviewed_declarations(self):
        for checkouts in ({"stage01": self.stage01},
                          {"stage01": self.stage01, "stage05": self.stage05,
                           "stage02": self.stage01},
                          {"stage01": self.stage01, "stage05": None}):
            out = self.root / "invalid-product-corpus"
            with self.assertRaisesRegex(ValueError, "checkout set differs"):
                reviewed.build_corpus(self.target, self.dependency, out, "node",
                                      database_checkouts=checkouts)
            self.assertFalse(out.exists())

    def test_declared_inventory_raw_bytes_and_path_guards(self):
        declarations = reviewed.reviewed_sources()
        self.assertEqual(set(declarations), {"errgroup-v2", "real-module", "stage01", "stage05", "sample-summary-v2"})
        for declaration in declarations.values():
            raw, record = reviewed.read_source_inventory(declaration)
            self.assertEqual(reviewed.bundle.sha(raw), declaration["source_inventory"]["sha256"])
            self.assertIsInstance(record, dict)
        source = declarations["stage05"]
        inventory = source["source_inventory"]
        for invalid in ({"record": "../escape.json", "sha256": inventory["sha256"]},
                        {"record": inventory["record"], "sha256": "0" * 64}):
            with self.assertRaisesRegex(ValueError, "source inventory"):
                reviewed.read_source_inventory({**source, "source_inventory": invalid})
        with tempfile.TemporaryDirectory(dir=self.root) as td:
            fake = Path(td)
            audits = fake / "docs" / "audits"
            audits.mkdir(parents=True)
            (audits / "alias").symlink_to(ROOT / "docs" / "audits" / "g2-inventory-20261209",
                                          target_is_directory=True)
            (audits / "link.json").symlink_to(ROOT / "docs" / "audits" / inventory["record"])
            with patch.object(reviewed, "ROOT", fake):
                for path in ("alias/stage05.json", "link.json"):
                    with self.assertRaisesRegex(ValueError, "invalid source inventory"):
                        reviewed.read_source_inventory({**source, "source_inventory":
                                                        {**inventory, "record": path}})

    def test_declared_dependency_selection_guards(self):
        declarations = reviewed.reviewed_sources()
        verified = reviewed.reviewed_dependency_inputs(list(declarations.values()),
            {("golang.org/x/sync", "v0.7.0"): self.dependency})
        self.assertEqual(reviewed.candidate_dependencies(declarations["stage05"], verified), {})
        self.assertEqual(set(reviewed.candidate_dependencies(declarations["errgroup-v2"], verified)), set(verified))
        with self.assertRaisesRegex(ValueError, "missing/extra"):
            reviewed.reviewed_dependency_inputs(list(declarations.values()), {})
        with self.assertRaisesRegex(ValueError, "missing/extra"):
            reviewed.reviewed_dependency_inputs(list(declarations.values()),
                {("golang.org/x/sync", "v0.7.0"): self.dependency, ("example.com/extra", "v1.0.0"): self.dependency})
        wrong = self.root / "wrong.zip"
        wrong.write_bytes(b"not the declared archive")
        with self.assertRaisesRegex(ValueError, "digest mismatch"):
            reviewed.reviewed_dependency_inputs(list(declarations.values()),
                {("golang.org/x/sync", "v0.7.0"): wrong})

    def test_new_fixed_local_module_uses_same_materializer(self):
        # Synthetic source-bound inventory exercises the generic local
        # admission path; it is not registered or executed in the product.
        with tempfile.TemporaryDirectory(dir=self.root) as td:
            fake = Path(td)
            source = fake / "experiments" / "new-module"
            source.mkdir(parents=True)
            files = {"go.mod": b"module example.com/new\n\ngo 1.27\n",
                     "value.go": b"package newmodule\nconst Value = 1\n"}
            for name, raw in files.items():
                (source / name).write_bytes(raw)
            def git(*args):
                return subprocess.check_output(["git", "-C", str(fake), *args]).decode().strip()
            git("init", "-q")
            git("config", "user.name", "ForgeLab test")
            git("config", "user.email", "test@example.invalid")
            git("add", ".")
            git("commit", "-qm", "reviewed source")
            declaration = dict(id="new-module", source=dict(repository="bruceblink/forgelab",
                stage_tag="", commit=git("rev-parse", "HEAD"), tree=git("rev-parse", "HEAD^{tree}")), editable_files=[],
                materialization=dict(kind="repo-module", module_root="experiments/new-module"))
            inventory = dict(module_path="example.com/new", language="go1.27", mod_mode="readonly",
                files=[dict(path=k, bytes=len(v), sha256=reviewed.bundle.sha(v), role="source")
                       for k, v in files.items()])
            record = dict(format="forgelab-reviewed-local-module-v1", source=declaration["source"],
                          module_root="experiments/new-module", inventory=inventory)
            raw = json.dumps(record).encode()
            with patch.object(reviewed, "ROOT", fake):
                actual, data = reviewed.prepare_repo_module(declaration, raw, record)
                self.assertEqual((actual, data), (inventory, files))
                with self.assertRaisesRegex(ValueError, "identity mismatch"):
                    reviewed.prepare_repo_module(declaration, raw, {**record, "source": {}})
                for field in ("commit", "tree"):
                    forged = {**declaration, "source": {**declaration["source"], field: "a" * 40}}
                    with self.assertRaises(ValueError):
                        reviewed.prepare_repo_module(forged, raw, {**record, "source": forged["source"]})
                (source / "extra.go").write_bytes(b"package newmodule\n")
                with self.assertRaisesRegex(ValueError, "file set differs"):
                    reviewed.prepare_repo_module(declaration, raw, record)

    def test_historical_errgroup_index_root_matches_fixed_adapter(self):
        declaration = reviewed.reviewed_sources()["errgroup-v2"]
        self.assertEqual(declaration["materialization"]["origin_root"], reviewed.errgroup.SUBTREE)
        altered = {**declaration, "materialization": {
            **declaration["materialization"], "origin_root": "experiments/other-module"}}
        out = self.root / "wrong-historical-root"
        with patch.object(reviewed.errgroup, "origin") as origin:
            with self.assertRaisesRegex(ValueError, "fixed errgroup source identity drift"):
                reviewed.build_local_candidate(altered, {}, self.target, self.root, out, "node")
            origin.assert_not_called()
        self.assertFalse(out.exists())

    def test_inventory_and_historical_helper_exclusion(self):
        files, inventory, ident, evidence = reviewed.admit_stage05(self.stage05)
        rows = {r["path"]: r for r in inventory["files"]}
        self.assertEqual(len(files), 38)
        self.assertEqual(len([r for r in rows.values() if r["role"] == "source"]), 23)
        self.assertEqual(len([r for r in rows.values() if r["role"] == "excluded"]), 15)
        helper = rows["stages/stage05/testdata/history_check.go"]
        self.assertEqual((helper["role"], helper["reason"]), ("excluded", "historical-fixture-tool"))
        self.assertEqual(helper["sha256"], "990e7a937ac576d9447ae14a8777856c0c439bd243bea9821f57e2ee2d734ce2")
        self.assertEqual(reviewed.bundle.sha(files[helper["path"]]), helper["sha256"])
        self.assertEqual(inventory["mod_mode"], "readonly")
        self.assertEqual(ident["editable_files"], [])
        self.assertEqual(ident["origin_evidence_sha256"], reviewed.bundle.sha(evidence))

    def test_unsupported_stage_and_wrong_commit_rejected(self):
        with self.assertRaisesRegex(ValueError, "unsupported reviewed database stage"):
            reviewed.admit_database_source("stage02", self.stage05)
        out = self.root / "wrong"
        with self.assertRaisesRegex(ValueError, "commit mismatch"):
            reviewed.build_stage05(self.stage01, self.target, out)
        self.assertFalse(out.exists())

    def test_dirty_helper_and_extra_file_rejected(self):
        out = self.root / "bad"
        path = self.clone / "stages/stage05/testdata/history_check.go"
        original = path.read_bytes()
        try:
            path.write_bytes(original + b"\n// drift\n")
            with self.assertRaisesRegex(ValueError, "checkout has tracked"):
                reviewed.build_stage05(self.clone, self.target, out)
            self.assertFalse(out.exists())
        finally:
            path.write_bytes(original)
        extra = self.clone / "unexpected.go"
        try:
            extra.write_text("package unexpected\n")
            with self.assertRaisesRegex(ValueError, "checkout has tracked"):
                reviewed.build_stage05(self.clone, self.target, out)
            self.assertFalse(out.exists())
        finally:
            extra.unlink()
        reviewed.admit_stage05(self.clone)

    def test_private_output_guards(self):
        out = self.root / "requires-stage01"
        with self.assertRaisesRegex(ValueError, "requires the Stage 01 checkout"):
            reviewed.build_corpus(self.target, self.dependency, out, "node", stage05_checkout=self.stage05)
        self.assertFalse(out.exists())
        with self.assertRaisesRegex(ValueError, "outside database checkout"):
            reviewed.build_corpus(self.target, self.dependency, self.clone / "corpus", "node",
                                  self.stage01, self.clone)
        self.assertFalse((self.clone / "corpus").exists())
        for path in (self.clone / "candidate", ROOT / "candidate"):
            with self.assertRaisesRegex(ValueError, "outside both repositories"):
                reviewed.build_stage05(self.clone, self.target, path)
            self.assertFalse(path.exists())
        existing = self.root / "existing"
        existing.mkdir()
        with self.assertRaisesRegex(ValueError, "output exists"):
            reviewed.build_stage05(self.stage05, self.target, existing)
        self.assertEqual(list(existing.iterdir()), [])

    def test_identity_mismatch_is_not_promoted(self):
        out = self.root / "mismatch"
        # A test double only injects the post-build mismatch. The actual
        # five-candidate test above independently builds and verifies bytes.
        with patch.object(reviewed.bundle, "build_candidate", return_value={"status": "changed"}):
            with self.assertRaisesRegex(ValueError, "candidate differs from reviewed G3 identity"):
                reviewed.build_stage05(self.stage05, self.target, out)
        self.assertFalse(out.exists())


if __name__ == "__main__":
    unittest.main(verbosity=2)
