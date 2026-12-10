#!/usr/bin/env python3
"""G3 bundle reference tests. Actual target artifacts require fixed offline inputs."""
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import unittest
import zipfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "runner/builder"))
import module_bundle as bundle
import verify_host_recipe


def load(name, relative):
    spec = importlib.util.spec_from_file_location(name, ROOT / relative)
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result


refs = load("graph_reference", "tests/g3-module-graph.test.py")
source_auditor = load("source_auditor", "scripts/audit-g2-source-inventory.py")
G2_MAIN = "8e884177deadbfc4fc0ff318f198b6e8a5bfe105"
G2_TREE = "3e2534fb07a0de18c5ff25869a173d70da80cfbd"
X_SYNC_SHA = "20b01085240e661bffc7f59383f21b90f112d669784220c6e59c801243216d22"


def make_identity(name, source, evidence, editable=()):
    return dict(experiment=name, revision="candidate-20261209", source=source,
                origin_evidence_sha256=bundle.sha(evidence), editable_files=list(editable),
                timeout_ms=120000)


def summary(out):
    return json.loads((out / "verification.json").read_bytes())


class PackTests(unittest.TestCase):
    def test_pack_deterministic_and_exact_members(self):
        files = {"src/go.mod": b"module example.invalid/demo\n", "tool/compile": b"\x00fixture",
                 "recipe/test.go": b"package main\n"}
        records = {p: bundle.record(p, b, p.split("/")[0] if not p.startswith("src/") else "source")
                   for p, b in files.items()}
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            a, b = root / "a", root / "b"
            a.mkdir()
            b.mkdir()
            first = bundle.pack(files, records, a)
            second = bundle.pack(dict(reversed(list(files.items()))), records, b)
            self.assertEqual(first, second)
            raw = b"".join((a / f"part-{c['index']:02d}.bin").read_bytes() for c in first["chunks"])
            self.assertEqual(bundle.sha(raw), first["sha256"])
            self.assertEqual(raw[3:8], b"\0" * 5)
            with tarfile.open(fileobj=io.BytesIO(raw), mode="r:gz") as archive:
                self.assertEqual(archive.getnames(), sorted(files))
                for m in archive:
                    self.assertEqual(archive.extractfile(m).read(), files[m.name])
                    self.assertEqual((m.uid, m.gid, m.mtime, m.uname, m.gname), (0, 0, 0, "", ""))

    def test_pack_rejects_changed_member(self):
        with tempfile.TemporaryDirectory() as td:
            with self.assertRaisesRegex(ValueError, "record mismatch"):
                bundle.pack({"src/go.mod": b"changed"}, {"src/go.mod": bundle.record("src/go.mod", b"original", "source")},
                            Path(td))
            self.assertEqual(list(Path(td).iterdir()), [])

    def test_pack_rejects_case_and_prefix_collisions(self):
        with tempfile.TemporaryDirectory() as td:
            for names in (("src/a", "src/A/x"), ("src/a", "src/a/x"),
                          ("src/A/x", "src/a/y")):
                data = {p: b"x" for p in names}
                rows = {p: bundle.record(p, v, "source") for p, v in data.items()}
                with self.assertRaisesRegex(ValueError, "collision"):
                    bundle.pack(data, rows, Path(td))

    def test_wrong_target_archive_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            path = Path(td) / "go.tar.gz"
            path.write_bytes(b"not a target toolchain")
            with self.assertRaisesRegex(ValueError, "archive size/type"):
                bundle.read_target_tools(path)

    def test_zip_duplicate_and_wrong_prefix_rejected(self):
        def zipped(rows):
            raw = io.BytesIO()
            with zipfile.ZipFile(raw, "w") as z:
                for path, data in rows:
                    z.writestr(path, data)
            return raw.getvalue()
        prefix = "example.invalid/dep@v1.0.0/"
        good = (prefix + "go.mod", b"module example.invalid/dep\n")
        for rows in ([good, (prefix + "Go.mod", b"bad")],
                     [good, ("wrong/file.go", b"bad")],
                     [good, (prefix + "../file.go", b"bad")]):
            with self.assertRaises(ValueError):
                bundle.module_zip(zipped(rows), "example.invalid/dep", "v1.0.0")

    def test_missing_dependency_source_rejected(self):
        graph = {"archives": [{"kind": "module", "module_path": "example.invalid/dep", "version": "v1.0.0"}]}
        with self.assertRaisesRegex(ValueError, "missing/extra"):
            bundle.dependency_records(graph, {}, {}, {}, {})

    def test_no_output_on_origin_mismatch(self):
        with tempfile.TemporaryDirectory() as td:
            target = Path(td) / "candidate"
            identity = make_identity("bad", dict(repository="bruceblink/forgelab", stage_tag="",
                                                  commit=G2_MAIN, tree=G2_TREE), b"reviewed")
            with self.assertRaisesRegex(ValueError, "origin evidence mismatch"):
                bundle.build_candidate(Path(td), {}, identity, b"modified", Path(td) / "missing", {}, target)
            self.assertFalse(target.exists())


class ActualBundleTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        target = os.environ.get("FORGELAB_G3_TARGET_GO")
        dep = os.environ.get("FORGELAB_G3_X_SYNC_ZIP")
        if not target or not dep:
            raise unittest.SkipTest("requires fixed Go ARM64 archive and x/sync source ZIP")
        cls.target = Path(target).resolve(strict=True)
        cls.dep = Path(dep).resolve(strict=True)
        cls.node = os.environ.get("FORGELAB_G3_NODE", "node")
        cls.temp = tempfile.TemporaryDirectory(prefix="forgelab-g3-bundle-tests-")
        cls.addClassCleanup(cls.temp.cleanup)
        cls.root = Path(cls.temp.name)
        cls.source = ROOT / "runner/contract/fixtures/real-go-module"
        tree = subprocess.check_output(["git", "-C", str(ROOT), "rev-parse",
                                        "HEAD:runner/contract/fixtures/real-go-module"], text=True).strip()
        if tree != "b39a74888dce5f57cde6f3b78b9044990b609889":
            raise AssertionError("fixed G2 real-module subtree mismatch")
        cls.real_evidence = (ROOT / "docs/audits/g2-real-module-20261209.json").read_bytes()
        cls.real_identity = make_identity("g3-real-module-reference",
                dict(repository="bruceblink/forgelab", stage_tag="", commit=G2_MAIN, tree=G2_TREE),
                cls.real_evidence)
        cls.real = cls.root / "real"
        cls.real_result = bundle.build_candidate(cls.source, refs.describe_real(), cls.real_identity,
                cls.real_evidence, cls.target, {}, cls.real, node=cls.node)

        cls.err_root = cls.root / "errgroup-input"
        files, _ = refs.errgroup.derive(refs.errgroup.origin(ROOT))
        refs.materialize(cls.err_root, files)
        cls.err_evidence = (ROOT / "docs/audits/g2-errgroup-input-20261209.json").read_bytes()
        cls.err_identity = make_identity("go-errgroup-cancellation",
                dict(repository="bruceblink/forgelab", stage_tag="",
                     commit="4ebf1c065a986751ecbefa97037c34cd150b8613",
                     tree="e4ecb701ac504098db4baefb304f2ca0a37871b9"),
                cls.err_evidence, ["src/taskgroup/run.go"])
        cls.err_identity["revision"] = "candidate-20261210"  # includes trusted edit checker
        cls.deps = {("golang.org/x/sync", "v0.7.0"): dict(path=cls.dep, sha256=X_SYNC_SHA)}
        cls.err = cls.root / "errgroup"
        cls.err_result = bundle.build_candidate(cls.err_root, refs.describe_errgroup(), cls.err_identity,
                cls.err_evidence, cls.target, cls.deps, cls.err, node=cls.node)

    def verify_again(self, path, expected):
        p = subprocess.run([self.node, str(ROOT / "runner/builder/verify_bundle.mjs"), str(path)],
                           text=True, capture_output=True, timeout=180, check=True)
        r = json.loads(p.stdout)
        for k, v in r.items():
            self.assertEqual(v, expected[k], k)

    def check_summary(self, result, units, targets, checks):
        self.assertEqual(result["status"], "G1_BYTES_VERIFIED")
        self.assertEqual(result["registration"], "NOT_RUN")
        self.assertEqual(result["guest_acceptance"], "NOT_RUN")
        self.assertEqual(result["publication"], "NOT_AUTHORIZED")
        self.assertEqual((result["units"], result["targets"], result["checks"]), (units, targets, checks))
        self.assertLessEqual(result["expanded_bytes"], bundle.MAX_EXPANDED)
        self.assertLessEqual(result["compressed_bytes"], bundle.MAX_COMPRESSED)
        self.assertLessEqual(result["manifest_bytes"], 262144)
        self.assertLessEqual(result["chunks"], 12)

    def replay_recipe(self, out, result):
        replay = verify_host_recipe.replay(out, node=self.node)
        self.assertEqual(replay["manifest_sha256"], result["manifest_sha256"])
        self.assertEqual(replay["compiled_units"], result["units"])
        self.assertEqual(len(replay["linked_targets"]), result["targets"])
        self.assertEqual(replay["target_binary_execution"], "NOT_RUN")
        print("HOST_RECIPE_REFERENCE", json.dumps(replay, sort_keys=True), flush=True)

    def test_actual_real_module(self):
        self.check_summary(self.real_result, 7, 2, 5)
        self.verify_again(self.real, self.real_result)
        self.replay_recipe(self.real, self.real_result)
        self.assertEqual(self.real_result["base_module_sha256"],
                         json.loads(self.real_evidence)["base_module_sha256"])

    def test_actual_errgroup_dependency(self):
        self.check_summary(self.err_result, 4, 1, 5)
        self.verify_again(self.err, self.err_result)
        self.replay_recipe(self.err, self.err_result)
        m = json.loads((self.err / "manifest.json").read_bytes())
        self.assertEqual(len(m["modules"]), 1)
        self.assertEqual(m["modules"][0]["source_sha256"], X_SYNC_SHA)
        self.assertEqual(m["modules"][0]["module_path"], "golang.org/x/sync")
        self.assertEqual(m["modules"][0]["version"], "v0.7.0")
        self.assertEqual(m["editable_files"], ["src/taskgroup/run.go"])
        records = {r["path"]: r for r in m["files"]}
        self.assertEqual(records["tool/editcheck"]["role"], "tool")
        self.assertEqual(records["provenance/editcheck.go"]["role"], "provenance")
        self.assertEqual(records["provenance/editcheck.json"]["role"], "provenance")


    def test_repeat_real_bytes(self):
        again = self.root / "real-again"
        second = bundle.build_candidate(self.source, refs.describe_real(), self.real_identity,
                self.real_evidence, self.target, {}, again, node=self.node)
        self.assertEqual(second, self.real_result)
        self.assertEqual({p.name: bundle.sha(p.read_bytes()) for p in self.real.iterdir()},
                         {p.name: bundle.sha(p.read_bytes()) for p in again.iterdir()})

    def test_tampered_chunk_rejected(self):
        damaged = self.root / "damaged"
        damaged.mkdir()
        for f in self.real.iterdir():
            raw = f.read_bytes()
            if f.name == "part-00.bin":
                raw = raw[:100] + bytes([raw[100] ^ 1]) + raw[101:]
            (damaged / f.name).write_bytes(raw)
        p = subprocess.run([self.node, str(ROOT / "runner/builder/verify_bundle.mjs"), str(damaged)],
                           text=True, capture_output=True, timeout=180)
        self.assertNotEqual(p.returncode, 0)
        self.assertIn("ARTIFACT_DIGEST", p.stderr)

    def test_dependency_hash_mismatch_no_output(self):
        out = self.root / "bad-dependency"
        with self.assertRaisesRegex(ValueError, "dependency ZIP digest mismatch"):
            bundle.build_candidate(self.err_root, refs.describe_errgroup(), self.err_identity,
                    self.err_evidence, self.target, {("golang.org/x/sync", "v0.7.0"):
                        dict(path=self.dep, sha256="0" * 64)}, out, node=self.node)
        self.assertFalse(out.exists())

    def test_actual_database_references(self):
        parent = os.environ.get("FORGELAB_G3_DB_CHECKOUTS")
        if not parent:
            self.skipTest("requires two existing frozen database checkouts")
        for stage, units, targets, checks in (("stage01", 3, 1, 2), ("stage05", 21, 7, 47)):
            raw = (ROOT / "docs/audits/g2-inventory-20261209" / (stage + ".json")).read_bytes()
            fixed = json.loads(raw)
            source = (Path(parent) / stage).resolve(strict=True)
            before = source_auditor.inventory(source, fixed["commit"], fixed["tree"])
            self.assertEqual(set(before), {r["path"] for r in fixed["files"]})
            data, rows = {}, []
            for r in fixed["files"]:
                name = r["path"]
                value = (source / name).read_bytes()
                self.assertEqual((len(value), bundle.sha(value)), (r["bytes"], r["sha256"]))
                data[name] = value
                row = {k: r[k] for k in ("path", "bytes", "sha256")}
                if r["role"] in ("go-source", "internal-test", "external-test", "module-metadata"):
                    row["role"] = "source"
                else:
                    row.update(role="excluded", reason=r["role"])
                rows.append(row)
            dest = self.root / (stage + "-input")
            refs.materialize(dest, data)
            inventory = dict(module_path=fixed["module"], language=fixed["language"],
                             mod_mode="readonly", files=rows)
            identity = make_identity("go-sqldb-" + stage,
                    dict(repository=fixed["repository"], stage_tag=fixed["tag"],
                         commit=fixed["commit"], tree=fixed["tree"]), raw)
            out = self.root / stage
            result = bundle.build_candidate(dest, inventory, identity, raw, self.target, {},
                                            out, node=self.node)
            self.check_summary(result, units, targets, checks)
            self.verify_again(out, result)
            self.replay_recipe(out, result)
            self.assertEqual(before, source_auditor.inventory(source, fixed["commit"], fixed["tree"]))
            print("DB_BUNDLE_REFERENCE", stage, json.dumps(result, sort_keys=True), flush=True)

    @classmethod
    def tearDownClass(cls):
        print("REAL_BUNDLE_REFERENCE", json.dumps(cls.real_result, sort_keys=True), flush=True)
        print("ERRGROUP_BUNDLE_REFERENCE", json.dumps(cls.err_result, sort_keys=True), flush=True)


if __name__ == "__main__":
    unittest.main(verbosity=2)
