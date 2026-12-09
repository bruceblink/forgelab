#!/usr/bin/env python3
"""Prepare and verify the G2 errgroup pure-library input candidate.

Developer-side migration of pinned historical source only. No Manifest,
archive, test recipe, Registry, Guest launch, network fetch or registration.
The future common Module Builder must consume ordinary fixed module inputs;
this is not an experiment-specific compiler or execution backend.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
SUBTREE = "experiments/go-errgroup-cancellation"
ORIGIN_COMMIT = "4ebf1c065a986751ecbefa97037c34cd150b8613"
ORIGIN_TREE = "886bd56efeea7d53f99bf9c8bee5980957aa2ee4"
MODULE = "github.com/bruceblink/forgelab/experiments/go-errgroup-cancellation"
TARGET_PACKAGE = MODULE + "/taskgroup"
ACCEPTANCE = MODULE + "/internal/acceptance"
DEPENDENCY = "golang.org/x/sync/errgroup"
EDITABLE = "taskgroup/run.go"
TEST_NAMES = sorted((
    "TestCancellationPropagates", "TestFirstErrorReturned", "TestAllWorkersExit",
    "TestParentCancellation", "TestSuccess",
))
EXPECTED_FAILURES = sorted(set(TEST_NAMES) - {"TestSuccess"})
VENDOR = (
    "vendor/golang.org/x/sync/LICENSE",
    "vendor/golang.org/x/sync/PATENTS",
    "vendor/golang.org/x/sync/errgroup/errgroup.go",
    "vendor/golang.org/x/sync/errgroup/go120.go",
    "vendor/golang.org/x/sync/errgroup/pre_go120.go",
    "vendor/modules.txt",
)
COPIES = ("go.mod", "go.sum", "internal/acceptance/acceptance.go", *VENDOR)
ORIGINAL_PATHS = set(COPIES) | {
    "README.md", "contract.md", "problem.md", "solution/main.go",
    "solution/main_test.go", "starter/main.go", "starter/main_test.go",
}
ANCHOR = b'''package taskgroup

// Bind the already vendored errgroup provider in the fixed compile unit.
// The starter intentionally does not use it. The authorized replacement
// can import errgroup without introducing a new dependency or editing this file.
import _ "golang.org/x/sync/errgroup"
'''
ENV = {
    "GOTOOLCHAIN": "local", "GOWORK": "off", "GOENV": "off",
    "GOFLAGS": "", "GOEXPERIMENT": "", "GOPROXY": "off", "GOSUMDB": "off",
    "GOOS": "linux", "GOARCH": "arm64", "GOARM64": "v8.0", "CGO_ENABLED": "0",
}


class InputError(ValueError):
    pass


def require(ok, message):
    if not ok:
        raise InputError(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def execute(root, *args, env=None, expected=0):
    p = subprocess.run(args, cwd=root, env=env, stdout=subprocess.PIPE,
                       stderr=subprocess.PIPE, timeout=120, check=False)
    require(p.returncode == expected,
            f"{' '.join(args)}: expected exit {expected}, got {p.returncode}: "
            + p.stderr.decode("utf-8", "replace")[:1500] + "\n"
            + p.stdout.decode("utf-8", "replace")[-1200:])
    return p.stdout


def origin(repo):
    # Verify the complete pinned subtree even in a shallow CI checkout.
    # The original commit is the historical origin record, not a floating
    # branch resolution or a requirement to fetch old history at test time.
    tree = execute(repo, "git", "rev-parse", "HEAD:" + SUBTREE).decode().strip()
    require(tree == ORIGIN_TREE, "original experiment subtree drift")
    entries = {}
    for row in execute(repo, "git", "ls-tree", "-r", "-z", tree).split(b"\0"):
        if not row:
            continue
        meta, path = row.decode("utf-8").split("\t", 1)
        mode, kind, blob = meta.split()
        require(mode == "100644" and kind == "blob" and path in ORIGINAL_PATHS,
                f"unexpected original entry: {path}")
        data = execute(repo, "git", "cat-file", "blob", blob)
        actual = hashlib.sha1(b"blob " + str(len(data)).encode("ascii") + b"\0" + data).hexdigest()
        require(actual == blob, "original blob mismatch: " + path)
        require(path not in entries, "duplicate source path")
        entries[path] = {"blob": blob, "data": data}
    require(set(entries) == ORIGINAL_PATHS, "incomplete original source tree")
    return entries


def pure_library(data):
    require(data.startswith(b"package main\n"), "unexpected old package declaration")
    return b"package taskgroup\n" + data[len(b"package main\n"):]


def derive(entries):
    data = {p: v["data"] for p, v in entries.items()}
    require(set(data) == ORIGINAL_PATHS, "incomplete original input")
    require(data["go.mod"] ==
            (f"module {MODULE}\n\ngo 1.22\n\nrequire golang.org/x/sync v0.7.0\n").encode(),
            "module identity/language/dependency drift")
    tagged = b"//go:build negative_control\n\n"
    require(data["starter/main_test.go"].startswith(tagged), "starter test tag drift")
    require(data["starter/main_test.go"][len(tagged):] == data["solution/main_test.go"],
            "starter and solution acceptance wrappers differ")
    files = {p: data[p] for p in COPIES}
    files[EDITABLE] = pure_library(data["starter/main.go"])
    files["taskgroup/run_test.go"] = pure_library(data["solution/main_test.go"])
    files["taskgroup/dependencies.go"] = ANCHOR
    solution = pure_library(data["solution/main.go"])
    require(solution != files[EDITABLE] and len(solution) <= 65536,
            "invalid reference edit")
    return files, solution


def source_map():
    result = []
    for path in COPIES:
        result.append({"origin": path, "destination": path,
                       "action": "byte-identical-copy"})
    result.extend([
        {"origin": "starter/main.go", "destination": EDITABLE,
         "action": "replace-package-declaration-only"},
        {"origin": "solution/main.go", "destination": "../solution-edit.go.txt",
         "action": "replace-package-declaration-only; authorized replacement, not active source"},
        {"origin": "solution/main_test.go", "destination": "taskgroup/run_test.go",
         "action": "replace-package-declaration-only"},
        {"origin": "starter/main_test.go", "destination": "taskgroup/run_test.go",
         "action": "prove identical to solution wrapper after removing exact negative_control prefix"},
    ])
    for path in ("README.md", "contract.md", "problem.md"):
        result.append({"origin": path, "destination": None,
                       "action": "retain historical teaching documentation in origin tree, not build input"})
    require({r["origin"] for r in result} == ORIGINAL_PATHS, "unmapped original path")
    return sorted(result, key=lambda r: r["origin"])


def file_records(files):
    return [{"path": p, "bytes": len(b), "sha256": digest(b)}
            for p, b in sorted(files.items())]


def write_candidate(destination, files, solution):
    # Never write into the repository or overwrite an existing destination.
    destination = destination.resolve()
    require(destination != ROOT and ROOT not in destination.parents,
            "candidate output must be outside the repository")
    destination.mkdir(parents=False, exist_ok=False)
    module = destination / "module"
    module.mkdir()
    for path, data in files.items():
        p = module / path
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)
    # Reference replacement is not an active module source or a second
    # command package; the runner will later apply it as an authorized edit.
    (destination / "solution-edit.go.txt").write_bytes(solution)
    return module


def objects(data):
    text = data.decode("utf-8")
    dec = json.JSONDecoder()
    at = 0
    while at < len(text):
        if text[at].isspace():
            at += 1
            continue
        row, at = dec.raw_decode(text, at)
        require(isinstance(row, dict) and not row.get("Error") and not row.get("Incomplete"),
                "incomplete Go metadata")
        yield row


def build_environment():
    env = {**os.environ, **ENV}
    env.pop("GOROOT", None)
    return env


def metadata(module, env):
    packages = list(objects(execute(module, "go", "list", "-mod=vendor", "-json", "./...", env=env)))
    require({p["ImportPath"] for p in packages} == {ACCEPTANCE, TARGET_PACKAGE}
            and len(packages) == 2, "unexpected active module package set")
    require(all(p["Name"] != "main" and p.get("Module", {}).get("Main") is True
                and not any(p.get(k) for k in (
                    "CgoFiles", "CFiles", "CXXFiles", "MFiles", "HFiles",
                    "FFiles", "SFiles", "SwigFiles", "SwigCXXFiles", "SysoFiles",
                    "EmbedFiles", "TestEmbedFiles", "XTestEmbedFiles",
                    "IgnoredGoFiles", "IgnoredOtherFiles", "InvalidGoFiles"))
                for p in packages), "unsupported or excluded local source")
    ordinary = {p["ImportPath"]: p for p in packages}
    require(ordinary[ACCEPTANCE]["GoFiles"] == ["acceptance.go"]
            and ordinary[TARGET_PACKAGE]["GoFiles"] == ["dependencies.go", "run.go"]
            and ordinary[TARGET_PACKAGE]["TestGoFiles"] == ["run_test.go"]
            and not any(p.get("XTestGoFiles") for p in packages),
            "local source or test file set differs")
    deps = list(objects(execute(module, "go", "list", "-mod=vendor", "-deps", "-test", "-json", "./...", env=env)))
    vendor = [p for p in deps if p.get("Module") and not p["Module"].get("Main")]
    require(len(vendor) == 1 and vendor[0]["ImportPath"] == DEPENDENCY
            and vendor[0]["Module"]["Path"] == "golang.org/x/sync"
            and vendor[0]["Module"]["Version"] == "v0.7.0"
            and vendor[0]["GoFiles"] == ["errgroup.go", "go120.go"]
            and vendor[0].get("IgnoredGoFiles") == ["pre_go120.go"],
            "vendor dependency or constraint selection differs")
    excluded = module / "vendor/golang.org/x/sync/errgroup/pre_go120.go"
    require(b"//go:build !go1.20\n" in excluded.read_bytes(),
            "vendor exclusion condition differs")
    standard = sorted({p["ImportPath"] for p in deps if p.get("Standard")})
    variants = {}
    for p in deps:
        if p.get("Standard") or p in vendor:
            continue
        name = p["ImportPath"]
        require(p.get("Module", {}).get("Main") is True, "unbound external package: " + name)
        require(name not in variants, "duplicate compile variant")
        generated = name == TARGET_PACKAGE + ".test" and p["Name"] == "main"
        files = [] if generated else sorted(p.get("GoFiles", []))
        variants[name] = {"import_path": name, "name": p["Name"],
                          "for_test": p.get("ForTest", ""), "generated_testmain": generated,
                          "files": files, "imports": sorted(set(p.get("Imports", []))),
                          "import_map": p.get("ImportMap", {})}
    internal = TARGET_PACKAGE + " [" + TARGET_PACKAGE + ".test]"
    expected = {
        ACCEPTANCE: ("acceptance", "", False, ["acceptance.go"]),
        TARGET_PACKAGE: ("taskgroup", "", False, ["dependencies.go", "run.go"]),
        internal: ("taskgroup", TARGET_PACKAGE, False, ["dependencies.go", "run.go", "run_test.go"]),
        TARGET_PACKAGE + ".test": ("main", "", True, []),
    }
    require(set(variants) == set(expected), "compile variant set differs")
    known = set(variants) | set(standard) | {DEPENDENCY}
    for name, v in variants.items():
        require((v["name"], v["for_test"], v["generated_testmain"], v["files"]) == expected[name],
                "variant identity/file set differs: " + name)
        require(set(v["imports"]) <= known, "unbound direct import: " + name)
    return {"packages": sorted(ordinary), "local_variants": [variants[k] for k in sorted(variants)],
            "standard_import_paths": standard, "external_dependency":
            {"module": "golang.org/x/sync", "version": "v0.7.0", "import_path": DEPENDENCY,
             "active_files": vendor[0]["GoFiles"], "excluded_files": vendor[0]["IgnoredGoFiles"],
             "exclusion_condition": "!go1.20 is false under Go 1.27.4"},
            "dependency_records": len(deps)}


def native_tests(module, env, failed=False, race=False):
    native = {**env, "GOARCH": "amd64", "CGO_ENABLED": "1" if race else "0"}
    native.pop("GOARM64", None)
    args = ["go", "test", "-mod=vendor", "-count=1", "-timeout=30s", "-json"]
    if race:
        args.append("-race")
    args.append("./...")
    raw = execute(module, *args, env=native, expected=1 if failed else 0)
    rows = [json.loads(line) for line in raw.splitlines()]
    passed = sorted(r["Test"] for r in rows
                    if r.get("Action") == "pass" and r.get("Test") and r["Package"] == TARGET_PACKAGE)
    failures = sorted(r["Test"] for r in rows
                      if r.get("Action") == "fail" and r.get("Test") and r["Package"] == TARGET_PACKAGE)
    skipped = [r for r in rows if r.get("Action") == "skip" and r.get("Test")]
    require(all(not r.get("Test") or r.get("Package") == TARGET_PACKAGE for r in rows),
            "unexpected tests outside the fixed target")
    terminal = [r.get("Action") for r in rows
                if r.get("Package") == TARGET_PACKAGE and not r.get("Test")
                and r.get("Action") in ("pass", "fail", "skip")]
    require(terminal == (["fail"] if failed else ["pass"]), "target package terminal mismatch")
    require(not skipped and failures == (EXPECTED_FAILURES if failed else [])
            and passed == (["TestSuccess"] if failed else TEST_NAMES),
            "observed test outcomes differ from the historical behavior")
    require(sorted(passed + failures) == TEST_NAMES, "incomplete test closure")
    return {"exit": 1 if failed else 0, "passed": passed, "failed": failures, "skipped": []}


def verify(repo):
    entries = origin(repo)
    files, solution = derive(entries)
    env = build_environment()
    version = execute(repo, "go", "env", "GOVERSION", env=env).decode().strip()
    require(version == "go1.27.4", "Go toolchain mismatch")
    actual = json.loads(execute(repo, "go", "env", "-json", "GOOS", "GOARCH",
                                "GOARM64", "CGO_ENABLED", "GOHOSTOS", "GOHOSTARCH", env=env))
    require(actual == {"GOOS": "linux", "GOARCH": "arm64", "GOARM64": "v8.0",
                       "CGO_ENABLED": "0", "GOHOSTOS": "linux", "GOHOSTARCH": "amd64"},
            "target/host identity mismatch")
    with tempfile.TemporaryDirectory(prefix="forgelab-errgroup-input-") as tmp:
        root = Path(tmp)
        base = write_candidate(root / "base", files, solution)
        edited = write_candidate(root / "edited", files, solution)
        (edited / EDITABLE).write_bytes(solution)
        repeat = write_candidate(root / "repeat", files, solution)
        def contents(p):
            return {x.relative_to(p).as_posix(): x.read_bytes()
                    for x in p.rglob("*") if x.is_file()}
        require(contents(base) == contents(repeat) == files, "base materialization drift")
        expected_edited = {**files, EDITABLE: solution}
        require(contents(edited) == expected_edited, "edited materialization drift")
        before = metadata(base, env)
        after = metadata(edited, env)
        before_variants = {v["import_path"]: v for v in before["local_variants"]}
        after_variants = {v["import_path"]: v for v in after["local_variants"]}
        require(before_variants.keys() == after_variants.keys(), "edit changed variant set")
        removed_imports = {}
        for name, a in after_variants.items():
            b = before_variants[name]
            require({k: v for k, v in a.items() if k != "imports"} ==
                    {k: v for k, v in b.items() if k != "imports"}, "edit changed variant identity")
            require(set(a["imports"]) <= set(b["imports"]), "edit adds unbound import")
            removed_imports[name] = sorted(set(b["imports"]) - set(a["imports"]))
        require(before["external_dependency"] == after["external_dependency"]
                and before["standard_import_paths"] == after["standard_import_paths"],
                "edit changed dependency closure")
        require(DEPENDENCY in before_variants[TARGET_PACKAGE]["imports"],
                "fixed provider not in base compile unit")
        starter = native_tests(base, env, failed=True)
        positive = native_tests(edited, env)
        race = native_tests(edited, env, race=True)
        native = {**env, "GOARCH": "amd64"}
        native.pop("GOARM64", None)
        for module in (base, edited):
            execute(module, "go", "vet", "-mod=vendor", "./...", env=native)
        # Produce actual ARM64 test binaries as a developer-side build check.
        # Never execute them on the host or use them as Guest inputs.
        for label, module in (("base", base), ("edited", edited)):
            out = root / (label + "-arm64.test")
            execute(module, "go", "test", "-mod=vendor", "-c", "-o", str(out),
                    "./taskgroup", env=env)
            header = out.read_bytes()[:20]
            require(header[:6] == b"\x7fELF\x02\x01" and int.from_bytes(header[18:20], "little") == 183,
                    "cross-compiled test is not Linux AArch64 ELF")
        require(contents(base) == contents(repeat) == files and contents(edited) == expected_edited,
                "native reference changed fixed source bytes")
    return {
        "format": "forgelab-g2-errgroup-input-v1", "status": "PARTIAL",
        "source_repository": "bruceblink/forgelab", "origin_commit": ORIGIN_COMMIT,
        "origin_subtree": ORIGIN_TREE, "go_version": version, "target": "linux/arm64",
        "language": "go1.22", "build_tags": [], "editable_files": ["src/" + EDITABLE],
        "origin_files": [{"path": p, "git_blob": v["blob"], "bytes": len(v["data"]),
                          "sha256": digest(v["data"])} for p, v in sorted(entries.items())],
        "source_map": source_map(),
        "generated_fixed_files": [{"path": "taskgroup/dependencies.go", "sha256": digest(ANCHOR),
                                   "purpose": "bind existing errgroup import before any edit"}],
        "base_files": file_records(files), "effective_files": file_records(expected_edited),
        "reference_edit": {"path": "src/" + EDITABLE, "bytes": len(solution), "sha256": digest(solution)},
        "base_metadata": before, "edited_metadata": after, "removed_imports": removed_imports,
        "checks": TEST_NAMES, "starter_native": starter, "solution_native": positive,
        "solution_race": race, "vet_exit": 0, "arm64_cross_compile": "PASS_BOTH",
        "registration": "BLOCKED_PENDING_G2_GATES", "guest_acceptance": "NOT_RUN",
        "license_source_distribution": "NOT_CLOSED",
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--materialize", type=Path, help="new output directory outside repository; otherwise verify")
    args = p.parse_args()
    try:
        if args.materialize:
            files, solution = derive(origin(ROOT))
            write_candidate(args.materialize, files, solution)
            print("Prepared developer-only candidate in " + str(args.materialize))
        else:
            print(json.dumps(verify(ROOT), ensure_ascii=True, sort_keys=True, indent=2))
    except (InputError, OSError, ValueError, KeyError, subprocess.TimeoutExpired) as exc:
        print("G2 ERRGROUP INPUT BLOCKED: " + str(exc), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
