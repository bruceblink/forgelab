#!/usr/bin/env python3
"""Real Go graph-stage references and fail-closed regressions; no Guest execution."""
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, ROOT / path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


builder = load("module_graph", "runner/builder/module_graph.py")
errgroup = load("g2_errgroup", "scripts/verify-g2-errgroup-input.py")


def read_record(name):
    return json.loads((ROOT / "docs/audits" / name).read_bytes())


def describe_real():
    record = read_record("g2-real-module-20261209.json")
    rows = [{**r, "path": r["path"].removeprefix("src/"),
             "role": "fixture" if "/testdata/" in r["path"] else "source"}
            for r in record["files"]]
    return dict(module_path=record["module_path"], language=record["language"],
                mod_mode="readonly", files=rows)


def describe_errgroup():
    record = read_record("g2-errgroup-input-20261209.json")
    return dict(module_path=errgroup.MODULE, language=record["language"], mod_mode="vendor",
                files=[{**r, "role": "vendor" if r["path"].startswith("vendor/") else "source"}
                       for r in record["base_files"]])


def materialize(root, data):
    root.mkdir()
    for name, raw in data.items():
        dest = root / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(raw)


class GraphTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.real_root = ROOT / "runner/contract/fixtures/real-go-module"
        cls.real_desc = describe_real()
        cls.real = builder.generate(cls.real_root, cls.real_desc)
        cls.temp = tempfile.TemporaryDirectory(prefix="forgelab-g3-tests-")
        cls.addClassCleanup(cls.temp.cleanup)
        cls.err_root = Path(cls.temp.name) / "errgroup"
        data, _ = errgroup.derive(errgroup.origin(ROOT))
        materialize(cls.err_root, data)
        cls.err_desc = describe_errgroup()
        cls.err = builder.generate(cls.err_root, cls.err_desc)

    def test_real_graph(self):
        self.assertEqual(len(self.real["packages"]), 2)
        self.assertEqual(len(self.real["compile_units"]), 7)
        self.assertEqual(len(self.real["archives"]), 129)
        self.assertEqual(len(self.real["test_targets"]), 2)
        names = {t["package"].rsplit("/", 1)[-1]: t["checks"] for t in self.real["test_targets"]}
        self.assertEqual(names, {"counter": ["TestDifference", "TestValue"],
                                 "report": ["TestFixture", "TestPublicAPI", "TestValue"]})

    def test_fixed_source_digest(self):
        record = read_record("g2-real-module-20261209.json")
        self.assertEqual(self.real["base_module_sha256"], record["base_module_sha256"])
        self.assertEqual([{k: r[k] for k in ("path", "bytes", "sha256")}
                          for r in self.real["source_records"]], record["files"])
        for graph in (self.real, self.err):
            self.assertEqual(sum(r["bytes"] for r in graph["recipe_records"]), graph["recipe_bytes"])
            for row in graph["recipe_records"]:
                self.assertEqual(row["sha256"], builder.sha(graph["recipes"][row["path"]].encode()))

    def test_external_test_binds_internal_variant(self):
        units = {u["id"]: u for u in self.real["compile_units"]}
        report = self.real["module_path"] + "/report"
        external = units["xtest:" + report]
        self.assertIn(dict(import_path=report, provider="unit", target="itest:" + report),
                      external["imports"])
        target = next(t for t in self.real["test_targets"] if t["package"] == report)
        recipe = self.real["recipes"][target["linkcfg"]]
        self.assertIn("packagefile " + report + "=/tmp/forgelab/out/"
                      + builder.digest_text("itest:" + report) + ".a\n", recipe)
        self.assertNotIn(builder.digest_text("pkg:" + report) + ".a", recipe)
        self.assertIn(builder.digest_text("xtest:" + report) + ".a", recipe)

    def test_errgroup_graph(self):
        self.assertEqual(len(self.err["packages"]), 2)
        self.assertEqual(len(self.err["compile_units"]), 4)
        self.assertEqual(len(self.err["test_targets"]), 1)
        self.assertEqual(self.err["test_targets"][0]["checks"], errgroup.TEST_NAMES)
        external = [a for a in self.err["archives"] if a["kind"] == "module"]
        self.assertEqual(len(external), 1)
        self.assertEqual((external[0]["import_path"], external[0]["module_path"], external[0]["version"]),
                         ("golang.org/x/sync/errgroup", "golang.org/x/sync", "v0.7.0"))

    def test_deterministic_snapshots(self):
        self.assertEqual(self.real, builder.generate(self.real_root, self.real_desc))
        self.assertEqual(self.err, builder.generate(self.err_root, self.err_desc))

    def test_shared_std_archive_records(self):
        def std(graph):
            paths = {a["file"] for a in graph["archives"] if a["kind"] == "std"}
            return [r for r in graph["archive_records"] if r["path"] in paths]
        self.assertEqual(std(self.real), std(self.err))

    def test_no_publication_or_guest_claim(self):
        for graph in (self.real, self.err):
            self.assertEqual(graph["bundle"], "NOT_BUILT")
            self.assertEqual(graph["registration"], "NOT_RUN")
            self.assertEqual(graph["guest_acceptance"], "NOT_RUN")
            self.assertLessEqual(graph["archive_bytes"] + graph["source_bytes"] + graph["recipe_bytes"],
                                 builder.MAX_TOTAL)
            self.assertTrue(all("/home/" not in s and "/tmp/forgelab-g3-module-" not in s
                                for s in graph["recipes"].values()))

    def test_source_tamper_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "input"
            data = {r["path"]: (self.real_root / r["path"]).read_bytes() for r in self.real_desc["files"]}
            data["counter/sum.go"] += b"\n// tamper\n"
            materialize(root, data)
            with self.assertRaisesRegex(ValueError, "input bytes differ"):
                builder.generate(root, self.real_desc)

    def test_unlisted_source_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "input"
            data = {r["path"]: (self.real_root / r["path"]).read_bytes() for r in self.real_desc["files"]}
            data["counter/extra.go"] = b"package counter\n"
            materialize(root, data)
            with self.assertRaisesRegex(ValueError, "file set differs"):
                builder.generate(root, self.real_desc)

    def test_unreviewed_active_file_role_rejected(self):
        desc = {**self.real_desc, "files": [dict(r) for r in self.real_desc["files"]]}
        row = next(r for r in desc["files"] if r["path"] == "counter/sum.go")
        row.update(role="excluded", reason="invalid regression")
        with self.assertRaisesRegex(ValueError, "unreviewed or multiply classified"):
            builder.generate(self.real_root, desc)

    def test_unbound_import_and_mapping_rejected(self):
        with self.assertRaisesRegex(ValueError, "unbound archive import"):
            builder.compiler_imports({"Imports": ["missing"]}, {}, {})
        with self.assertRaisesRegex(ValueError, "ambiguous/stale ImportMap"):
            builder.compiler_imports({"Imports": ["unsafe"], "ImportMap": {"a": "b"}}, {}, {})
        with self.assertRaisesRegex(ValueError, "unsupported compiler import remapping"):
            builder.compiler_imports({"Imports": ["x [p.test]"], "ImportMap": {"wrong": "x [p.test]"}},
                                     {"x [p.test]": {"kind": "internal_test", "compiler_path": "x",
                                                     "id": "itest:x"}}, {})

    def test_repeated_go_metadata_import_normalizes_to_one_binding(self):
        self.assertEqual(builder.compiler_imports({"Imports": ["unsafe", "unsafe"]}, {}, {}),
                         [{"import_path": "unsafe", "provider": "builtin", "target": "unsafe"}])

    def test_cycle_rejected(self):
        with self.assertRaisesRegex(ValueError, "dependency cycle"):
            builder.topological({"a": ["b"], "b": ["a"]})

    def test_conflicting_link_identity_rejected(self):
        units = {"main": {"imports": [{"import_path": "p", "provider": "unit", "target": "itest:p"},
                                      {"import_path": "q", "provider": "unit", "target": "pkg:q"}]},
                 "itest:p": {"imports": []},
                 "pkg:q": {"imports": [{"import_path": "p", "provider": "unit", "target": "pkg:p"}]},
                 "pkg:p": {"imports": []}}
        with self.assertRaisesRegex(ValueError, "link identity conflict"):
            builder.link_bindings("main", units, {"runtime": {"imports": []}})

    def test_unknown_source_path_rejected(self):
        for path in ("../file.go", "/file.go", "a//b.go", "a/./b.go", "a\\b.go"):
            with self.subTest(path=path), self.assertRaises(ValueError):
                builder.path_ok(path)

    def test_external_only_and_testmain(self):
        files = {
            "go.mod": b"module example.test/fixture\n\ngo 1.27\n",
            "value.go": b"package fixture\nfunc Value() int {return 1}\n",
            "value_test.go": (b'package fixture_test\nimport ("os"; "testing"; "example.test/fixture")\n'
                              b'func TestMain(m *testing.M){os.Exit(m.Run())}\n'
                              b'func TestExternal(t *testing.T){if fixture.Value()!=1 {t.Fatal("bad")}}\n'),
        }
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "input"
            materialize(root, files)
            desc = dict(module_path="example.test/fixture", language="go1.27", mod_mode="readonly",
                        files=[dict(path=p, bytes=len(d), sha256=builder.sha(d), role="source")
                               for p, d in files.items()])
            graph = builder.generate(root, desc)
            self.assertEqual({u["kind"] for u in graph["compile_units"]},
                             {"package", "external_test", "testmain"})
            self.assertEqual(graph["test_targets"][0]["checks"], ["TestExternal"])
            self.assertTrue(any("_xtest.TestMain(m)" in t for t in graph["recipes"].values()))

    def test_generated_test_table_fails_closed(self):
        main = next(s for p, s in self.real["recipes"].items() if p.endswith(".go"))
        with self.assertRaisesRegex(ValueError, "unsupported generated test entry"):
            builder.testmain_checks(main.replace("TestValue\", _test.TestValue", "TestValue\", _test.Other").encode())
        with self.assertRaisesRegex(ValueError, "unsupported special test table"):
            builder.testmain_checks(main.replace("var benchmarks = []testing.InternalBenchmark{\n",
                                                "var benchmarks = []testing.InternalBenchmark{\n{\"BenchmarkX\", _test.BenchmarkX},\n").encode())


# Optional local reference replay of the actual frozen database checkouts.
# CI has the checked-in fixture and errgroup source; it does not fetch DB tags.
if os.environ.get("FORGELAB_G3_DB_CHECKOUTS"):
    source_auditor = load("g2_source_inventory", "scripts/audit-g2-source-inventory.py")

    class DatabaseGraphTests(unittest.TestCase):
        def replay(self, stage, packages, units, checks):
            record = read_record("g2-inventory-20261209/" + stage + ".json")
            source = (Path(os.environ["FORGELAB_G3_DB_CHECKOUTS"]) / stage).resolve(strict=True)
            before = source_auditor.inventory(source, record["commit"], record["tree"])
            self.assertEqual(set(before), {r["path"] for r in record["files"]})
            data, rows = {}, []
            for r in record["files"]:
                name = r["path"]
                raw = (source / name).read_bytes()
                self.assertEqual((len(raw), builder.sha(raw)), (r["bytes"], r["sha256"]))
                data[name] = raw
                row = {k: r[k] for k in ("path", "bytes", "sha256")}
                if r["role"] in ("go-source", "internal-test", "external-test", "module-metadata"):
                    row["role"] = "source"
                else:
                    row.update(role="excluded", reason=r["role"])
                rows.append(row)
            with tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp) / "input"
                materialize(root, data)
                desc = dict(module_path=record["module"], language=record["language"],
                            mod_mode="readonly", files=rows)
                graph = builder.generate(root, desc)
                self.assertEqual(graph, builder.generate(root, desc))
                self.assertEqual(len(graph["packages"]), packages)
                self.assertEqual(len(graph["compile_units"]), units)
                self.assertEqual(sum(len(t["checks"]) for t in graph["test_targets"]), checks)
                self.assertEqual(len(graph["archives"]), 129)
                print("DATABASE_GRAPH_REFERENCE", json.dumps({
                    "stage": stage, "files": len(rows), "packages": packages, "units": units,
                    "targets": len(graph["test_targets"]), "checks": checks,
                    "source_bytes": graph["source_bytes"], "archive_bytes": graph["archive_bytes"],
                    "recipe_bytes": graph["recipe_bytes"], "base_module_sha256": graph["base_module_sha256"],
                    "graph_sha256": builder.sha(json.dumps(graph, sort_keys=True,
                                                           separators=(",", ":")).encode()),
                }, sort_keys=True), flush=True)
            self.assertEqual(before, source_auditor.inventory(source, record["commit"], record["tree"]))

        def test_frozen_stage01(self):
            self.replay("stage01", 1, 3, 2)

        def test_frozen_stage05(self):
            self.replay("stage05", 7, 21, 47)


if __name__ == "__main__":
    unittest.main(verbosity=2)
