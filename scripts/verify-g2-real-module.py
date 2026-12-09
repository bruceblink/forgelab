#!/usr/bin/env python3
"""G2 independent real Go module reference. Not a builder or a Guest runner."""
import hashlib
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "runner/contract/fixtures/real-go-module"
MODULE = "github.com/bruceblink/forgelab/runner/contract/fixtures/real-go-module"
COUNTER, REPORT = MODULE + "/counter", MODULE + "/report"
TESTS = {
    COUNTER: {"TestDifference", "TestValue", "TestValue/empty", "TestValue/signed"},
    REPORT: {"TestValue", "TestPublicAPI", "TestFixture"},
}
PACKAGE_FILES = {
    COUNTER: ("counter", ["difference.go", "sum.go"], ["counter_test.go"], []),
    REPORT: ("report", ["prefix.go", "report.go"], ["report_test.go"], ["public_test.go"]),
}
FIXTURE = "report/testdata/expected.txt"
EXPECTED_FILES = {"go.mod", FIXTURE} | {
    name + "/" + f for name, ordinary, internal, external in PACKAGE_FILES.values()
    for f in ordinary + internal + external
}
TARGET = {"GOOS": "linux", "GOARCH": "arm64", "GOARM64": "v8.0", "CGO_ENABLED": "0"}


def require(ok, detail):
    if not ok:
        raise ValueError(detail)


def run(root, env, *args, exit_code=0):
    p = subprocess.run(args, cwd=root, env=env, capture_output=True,
                       timeout=120, check=False)
    require(p.returncode == exit_code, f"{args}: expected exit {exit_code}, got {p.returncode}\n"
            + p.stderr.decode("utf-8", "replace")[:1500]
            + p.stdout.decode("utf-8", "replace")[-1500:])
    return p.stdout


def sha(data):
    return hashlib.sha256(data).hexdigest()


def files_at(root):
    out = {}
    for parent, dirs, names in os.walk(root, followlinks=False):
        parent = Path(parent)
        for name in dirs:
            require(stat.S_ISDIR((parent / name).lstat().st_mode), "nonregular fixture directory")
        for name in names:
            p = parent / name
            require(stat.S_ISREG(p.lstat().st_mode), "nonregular fixture file")
            out[p.relative_to(root).as_posix()] = p.read_bytes()
    return out


def materialize(path, files):
    path.mkdir()
    for name, data in files.items():
        p = path / name
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)


def json_objects(raw):
    s = raw.decode()
    decoder = json.JSONDecoder()
    at = 0
    while at < len(s):
        if s[at].isspace():
            at += 1
            continue
        row, at = decoder.raw_decode(s, at)
        require(not row.get("Error") and not row.get("Incomplete"), "incomplete metadata")
        yield row


def metadata(root, env):
    rows = list(json_objects(run(root, env, "go", "list", "-mod=readonly", "-json", "./...")))
    require(len(rows) == 2 and {r["ImportPath"] for r in rows} == set(PACKAGE_FILES),
            "unexpected active package set")
    packages = []
    for r in rows:
        name, ordinary, internal, external = PACKAGE_FILES[r["ImportPath"]]
        require(r["Name"] == name and Path(r["Dir"]).resolve() == root / name,
                "package identity mismatch")
        require((r["GoFiles"], r.get("TestGoFiles", []), r.get("XTestGoFiles", []))
                == (ordinary, internal, external), "ordinary/internal/external file set mismatch")
        require(not any(r.get(k) for k in ("IgnoredGoFiles", "InvalidGoFiles", "CgoFiles",
                    "CFiles", "CXXFiles", "SFiles", "SysoFiles", "EmbedFiles",
                    "TestEmbedFiles", "XTestEmbedFiles")), "unsupported fixture source feature")
        packages.append({"import_path": r["ImportPath"], "name": name,
                         "ordinary": ordinary, "internal": internal, "external": external})
    modules = list(json_objects(run(root, env, "go", "list", "-mod=readonly", "-m", "-json", "all")))
    require(len(modules) == 1 and modules[0]["Main"] and modules[0]["Path"] == MODULE
            and modules[0]["GoVersion"] == "1.27", "unexpected module closure")
    deps = list(json_objects(run(root, env, "go", "list", "-mod=readonly", "-deps", "-test", "-json", "./...")))
    standard = {r["ImportPath"] for r in deps if r.get("Standard")}
    actual = {}
    counter_test = COUNTER + " [" + COUNTER + ".test]"
    report_test = REPORT + " [" + REPORT + ".test]"
    report_external = REPORT + "_test [" + REPORT + ".test]"
    expected = {
        COUNTER: ("counter", "", ["difference.go", "sum.go"]),
        counter_test: ("counter", COUNTER, ["counter_test.go", "difference.go", "sum.go"]),
        COUNTER + ".test": ("main", "", []),
        REPORT: ("report", "", ["prefix.go", "report.go"]),
        report_test: ("report", REPORT, ["prefix.go", "report.go", "report_test.go"]),
        report_external: ("report_test", REPORT, ["public_test.go"]),
        REPORT + ".test": ("main", "", []),
    }
    for r in deps:
        if r.get("Standard"):
            continue
        name = r["ImportPath"]
        require(r.get("Module", {}).get("Main") is True and name not in actual,
                "unexpected or duplicate nonstandard dependency")
        generated = name in (COUNTER + ".test", REPORT + ".test")
        files = [] if generated else sorted(r.get("GoFiles", []))
        actual[name] = {"import_path": name, "name": r["Name"],
                        "for_test": r.get("ForTest", ""), "generated_testmain": generated,
                        "files": files, "imports": sorted(set(r.get("Imports", []))),
                        "import_map": r.get("ImportMap", {})}
    require(set(actual) == set(expected), "local compile variant set mismatch")
    known = set(actual) | standard
    for name, v in actual.items():
        require((v["name"], v["for_test"], v["files"]) == expected[name],
                "compile variant file/identity mismatch: " + name)
        require(set(v["imports"]) <= known, "unbound direct import: " + name)
    # Preserve the actual compiler import identity; never substitute the
    # ordinary report archive for the internally recompiled report variant.
    require(COUNTER in actual[REPORT]["imports"] and COUNTER in actual[report_test]["imports"],
            "missing cross-package dependency")
    require(actual[report_external]["import_map"].get(REPORT) == report_test
            and report_test in actual[report_external]["imports"],
            "external test not bound to internal-test variant")
    require(actual[REPORT + ".test"]["import_map"].get(REPORT) == report_test
            and actual[REPORT + ".test"]["import_map"].get(REPORT + "_test") == report_external,
            "testmain import identity mismatch")
    require(actual[COUNTER + ".test"]["import_map"].get(COUNTER) == counter_test,
            "counter testmain import identity mismatch")
    return {"packages": sorted(packages, key=lambda x: x["import_path"]),
            "local_variants": [actual[k] for k in sorted(actual)],
            "standard_import_paths": sorted(standard), "dependency_records": len(deps),
            "external_modules": []}


def test_run(root, env, expected_failures=(), race=False):
    native = {**env, "GOARCH": "amd64", "CGO_ENABLED": "1" if race else "0"}
    native.pop("GOARM64", None)
    args = ["go", "test", "-mod=readonly", "-count=1", "-timeout=30s", "-json"]
    if race:
        args.append("-race")
    args.append("./...")
    expected_failures = set(expected_failures)
    rows = [json.loads(x) for x in run(root, native, *args,
                                      exit_code=int(bool(expected_failures))).splitlines()]
    expected = {p + "::" + n for p, tests in TESTS.items() for n in tests}
    observed = {}
    terminals = {}
    for r in rows:
        action = r.get("Action")
        if action not in ("pass", "fail", "skip"):
            continue
        package = r["Package"]
        require(package in TESTS, "unexpected test package")
        if r.get("Test"):
            check = package + "::" + r["Test"]
            require(check not in observed and action != "skip", "duplicate/skipped check")
            observed[check] = action
        else:
            require(package not in terminals, "duplicate package terminal")
            terminals[package] = action
    require(set(observed) == expected, "missing or extra actual tests")
    require({k for k, v in observed.items() if v == "fail"} == expected_failures,
            "unexpected test failures")
    require(terminals == {p: "fail" if any(k.startswith(p + "::") for k in expected_failures)
                          else "pass" for p in TESTS}, "package terminal mismatch")
    return {"exit": int(bool(expected_failures)), "checks": observed, "packages": terminals}


def verify():
    files = files_at(SOURCE)
    require(set(files) == EXPECTED_FILES, "fixture file set differs")
    require(files["go.mod"] == (f"module {MODULE}\n\ngo 1.27\n\ntoolchain go1.27.4\n").encode(),
            "module identity drift")
    require(files[FIXTURE] == b"total=9\n", "fixed expected fixture changed")
    env = {**os.environ, **TARGET, "GOTOOLCHAIN": "local", "GOWORK": "off",
           "GOENV": "off", "GOFLAGS": "", "GOEXPERIMENT": "", "GOPROXY": "off", "GOSUMDB": "off"}
    env.pop("GOROOT", None)
    require(run(SOURCE, env, "go", "env", "GOVERSION").strip() == b"go1.27.4", "wrong Go version")
    require(json.loads(run(SOURCE, env, "go", "env", "-json", *TARGET)) == TARGET, "wrong target")
    with tempfile.TemporaryDirectory(prefix="forgelab-g2-real-go-") as temp:
        root = Path(temp).resolve()
        original = root / "original"
        materialize(original, files)
        meta = metadata(original, env)
        positive = test_run(original, env)
        race = test_run(original, env, race=True)
        native = {**env, "GOARCH": "amd64"}
        native.pop("GOARM64", None)
        run(original, native, "go", "vet", "-mod=readonly", "./...")
        arch = {}
        for package in ("counter", "report"):
            output = root / (package + ".test")
            run(original, env, "go", "test", "-mod=readonly", "-c", "-o", str(output), "./" + package)
            with output.open("rb") as f:
                h = f.read(20)
            require(h[:6] == b"\x7fELF\x02\x01" and int.from_bytes(h[18:20], "little") == 183,
                    "not AArch64 ELF64")
            arch[package] = "PASS"
        # Actual negative references on disposable copies only. No invalid
        # candidate is admitted, and neither result comes from a mock.
        broken = root / "wrong-prefix"
        changed = dict(files)
        require(changed["report/prefix.go"].count(b'"total="') == 1, "prefix mutation ambiguous")
        changed["report/prefix.go"] = changed["report/prefix.go"].replace(b'"total="', b'"wrong="')
        materialize(broken, changed)
        negative = test_run(broken, env, {REPORT + "::" + t for t in TESTS[REPORT]})
        missing = root / "missing-fixture"
        materialize(missing, {p: b for p, b in files.items() if p != FIXTURE})
        missing_result = test_run(missing, env, {REPORT + "::TestFixture"})
        require(files_at(original) == files and files_at(SOURCE) == files, "source mutated")
    descriptors = [{"path": "src/" + name, "bytes": len(data), "sha256": sha(data)}
                   for name, data in sorted(files.items())]
    canonical = json.dumps({"module_path": MODULE, "files": descriptors},
                           sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode()
    checks = sorted(p + "::" + n for p, tests in TESTS.items() for n in tests if "/" not in n)
    return {"format": "forgelab-g2-real-module-v1", "go_version": "go1.27.4",
            "target": TARGET, "module_path": MODULE, "language": "go1.27",
            "build_tags": [], "editable_files": [], "files": descriptors,
            "base_module_sha256": sha(canonical), "metadata": meta,
            "registered_check_candidates": checks, "native": positive, "race": race,
            "vet_exit": 0, "arm64_cross_compile": arch,
            "negative_wrong_prefix": negative, "negative_missing_fixture": missing_result,
            "guest_acceptance": "NOT_RUN", "registration": "NOT_REGISTERED"}


if __name__ == "__main__":
    try:
        print(json.dumps(verify(), sort_keys=True, indent=2))
    except (OSError, KeyError, ValueError, subprocess.TimeoutExpired) as exc:
        print(f"G2 REAL MODULE BLOCKED: {exc}", file=sys.stderr)
        sys.exit(1)
