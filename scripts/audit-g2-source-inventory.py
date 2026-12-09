#!/usr/bin/env python3
"""G2 developer-side source inventory for the five frozen database snapshots.

Read existing pinned checkouts only. The output is normalized provenance, not
a Runner Manifest, a Module Builder, or an authorization to register/release.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import subprocess
import sys

SOURCES = {
    "stage01": ("stage-01-memory-kv", "66c799227429ca9b52a291413614dd8b79a61bf1", "4a3f7dcdb7507084a399ca3450fa8b16367d4a0c", 1),
    "stage02": ("stage-02-btree", "916c2c6393ebfa68826712e44847af9d3887659e", "7f080771460751418c2f09401454e256fd262052", 2),
    "stage03": ("stage-03-pager", "d3b75daf9648170f815da8c3bba6f17dae9a4a48", "3bd4a93db8e5b18b37ffee7127c484fbb183527e", 3),
    "stage04": ("stage-04-durable-kv", "5c3b67058f67b64d960b9ad9b29930e401f8212c", "8b055d6f268c846598a5287dcd40194897389b18", 5),
    "stage05": ("stage-05-table", "7196d7fdfe513368f12ff87266100bc4945d2f73", "aa947c406017d8fa637f31b5751331cdb3c1f998", 7),
}
MODULE = "github.com/bruceblink/go-sqldb"
HELPER = "stages/stage05/testdata/history_check.go"
HELPER_SHA256 = "990e7a937ac576d9447ae14a8777856c0c439bd243bea9821f57e2ee2d734ce2"
TARGET = {"GOOS": "linux", "GOARCH": "arm64", "GOARM64": "v8.0", "CGO_ENABLED": "0"}
BUILD_ENV = {
    **TARGET, "GOTOOLCHAIN": "local", "GOWORK": "off", "GOENV": "off",
    "GOFLAGS": "", "GOEXPERIMENT": "", "GOPROXY": "off", "GOSUMDB": "off",
}
FILE_FIELDS = {
    "GoFiles": "go-source", "TestGoFiles": "internal-test",
    "XTestGoFiles": "external-test", "IgnoredGoFiles": "constraint-exclusion",
}
UNSUPPORTED = ("CgoFiles", "CFiles", "CXXFiles", "MFiles", "HFiles", "FFiles",
               "SFiles", "SwigFiles", "SwigCXXFiles", "SysoFiles",
               "EmbedFiles", "TestEmbedFiles", "XTestEmbedFiles",
               "IgnoredOtherFiles", "InvalidGoFiles")
COMPONENT = re.compile(r"^[A-Za-z0-9._-]+$")


class AuditError(ValueError):
    pass


def require(ok, message):
    if not ok:
        raise AuditError(message)


def run(root, *argv, env=None):
    p = subprocess.run(argv, cwd=root, env=env, stdout=subprocess.PIPE,
                       stderr=subprocess.PIPE, check=False, timeout=120)
    require(p.returncode == 0, f"{' '.join(argv)}: exit {p.returncode}: "
            + p.stderr.decode("utf-8", "replace")[:1000])
    return p.stdout


def sha(data):
    return hashlib.sha256(data).hexdigest()


def safe_path(path):
    parts = path.split("/")
    require(all(COMPONENT.fullmatch(x) and x not in (".", "..") and
                not x.endswith(".") for x in parts), f"unsupported path: {path}")
    require(len(path.encode("ascii")) <= 512, f"path too long: {path}")
    return path


def verify_clean(root):
    require(not run(root, "git", "status", "--porcelain=v1", "-z",
                    "--untracked-files=all", "--ignored"),
            "checkout has tracked, untracked or ignored changes")


def inventory(root, commit, tree):
    require(run(root, "git", "rev-parse", "HEAD").decode().strip() == commit,
            "commit mismatch")
    require(run(root, "git", "rev-parse", "HEAD^{tree}").decode().strip() == tree,
            "tree mismatch")
    require(Path(run(root, "git", "rev-parse", "--show-toplevel").decode().strip())
            .resolve() == root, "not the repository root")
    verify_clean(root)
    records = {}
    spellings = {}
    raw = run(root, "git", "ls-tree", "-r", "-z", tree)
    for row in raw.split(b"\0"):
        if not row:
            continue
        meta, path = row.decode("utf-8").split("\t", 1)
        mode, kind, blob = meta.split()
        safe_path(path)
        require(kind == "blob" and mode in ("100644", "100755"), f"nonregular tree entry: {path}")
        parts = path.split("/")
        for i in range(1, len(parts) + 1):
            prefix = "/".join(parts[:i])
            key = prefix.lower()
            require(spellings.get(key, prefix) == prefix, f"case collision: {prefix}")
            spellings[key] = prefix
        current = root
        for part in parts[:-1]:
            current = current / part
            require(stat.S_ISDIR(current.lstat().st_mode), f"nonregular ancestor: {path}")
        p = root / path
        mode_bits = p.lstat().st_mode
        require(stat.S_ISREG(mode_bits), f"nonregular file: {path}")
        require(bool(mode_bits & stat.S_IXUSR) == (mode == "100755"), f"mode drift: {path}")
        data = p.read_bytes()
        # Git object identity, not only a caller-provided file hash.
        actual_blob = hashlib.sha1(b"blob " + str(len(data)).encode("ascii") +
                                   b"\0" + data).hexdigest()
        require(actual_blob == blob, f"blob bytes differ: {path}")
        records[path] = {"path": path, "mode": mode, "git_blob": blob,
                         "bytes": len(data), "sha256": sha(data)}
    # Detect extra inputs even if git status hides them through skip-worktree
    # or ignore configuration. Only repository-root .git metadata is skipped.
    actual = set()
    for parent, dirs, files in os.walk(root, followlinks=False):
        base = Path(parent)
        if base == root:
            dirs[:] = [d for d in dirs if d != ".git"]
            files = [f for f in files if f != ".git"]
        for d in dirs:
            require(stat.S_ISDIR((base / d).lstat().st_mode), f"nonregular directory: {base / d}")
        for f in files:
            p = base / f
            require(stat.S_ISREG(p.lstat().st_mode), f"nonregular file: {p}")
            actual.add(p.relative_to(root).as_posix())
    require(actual == set(records), "worktree file set differs from fixed Git tree")
    return records


def objects(raw):
    text = raw.decode("utf-8")
    decoder = json.JSONDecoder()
    at = 0
    while at < len(text):
        if text[at].isspace():
            at += 1
            continue
        row, at = decoder.raw_decode(text, at)
        require(isinstance(row, dict) and not row.get("Error") and not row.get("Incomplete"),
                "incomplete Go metadata")
        yield row


def relative_dir(root, row):
    try:
        return Path(row["Dir"]).resolve().relative_to(root).as_posix()
    except (KeyError, ValueError) as e:
        raise AuditError("package directory outside fixed checkout") from e


def local_file(root, row, name):
    require("/" not in name and "\\" not in name and name not in (".", ".."),
            f"unexpected Go file name: {name}")
    return safe_path((PurePosixPath(relative_dir(root, row)) / name).as_posix())


def classify(root, records, packages):
    evidence = {}
    normalized = []
    for row in packages:
        require(row.get("Module", {}).get("Main") is True and
                row["Module"]["Path"] == MODULE, "package not owned by pinned module")
        require(row.get("Name") not in ("main", "_"), f"unsupported command package: {row['ImportPath']}")
        require(not any(row.get(field) for field in UNSUPPORTED),
                f"unsupported source feature in {row['ImportPath']}")
        item = {"import_path": row["ImportPath"], "name": row["Name"],
                "directory": relative_dir(root, row)}
        for field, role in FILE_FIELDS.items():
            paths = sorted(local_file(root, row, f) for f in row.get(field, []))
            for path in paths:
                require(path in records, f"active Go file absent from fixed tree: {path}")
                require(path not in evidence, f"multiply classified source: {path}")
                # None of the frozen DB snapshots has an excluded active
                # package file. A future exclusion needs a reviewed proof.
                require(role != "constraint-exclusion", f"unreviewed Go constraint exclusion: {path}")
                evidence[path] = {"role": role, "package": row["ImportPath"]}
            item[field] = paths
        for field in ("Imports", "TestImports", "XTestImports"):
            item[field] = sorted(set(row.get(field, [])))
        normalized.append(item)
    for path, entry in records.items():
        if path in evidence:
            entry.update(evidence[path])
        elif path == "go.mod":
            entry["role"] = "module-metadata"
        elif path == HELPER and entry["sha256"] == HELPER_SHA256:
            entry["role"] = "historical-fixture-tool"
            entry["exclusion"] = "explicit helper package outside ./...; independently listed below"
        elif path.endswith(".md") and (path == "README.md" or path.startswith(("docs/", "stages/"))):
            entry["role"] = "documentation"
        elif path == ".github/workflows/go-test.yml":
            entry["role"] = "repository-ci"
        else:
            raise AuditError(f"unclassified tracked file: {path}")
    return sorted(normalized, key=lambda x: x["import_path"])


def verify_variants(packages, variants, standard):
    # The exact frozen DB corpus contains ordinary libraries and internal
    # tests only. Any new variant topology must be reviewed, not silently
    # omitted from this source-evidence profile.
    actual = {v["import_path"]: v for v in variants}
    require(len(actual) == len(variants), "duplicate local compile variant")
    expected = {}
    for p in packages:
        name = p["import_path"]
        require(p["GoFiles"] and p["TestGoFiles"] and not p["XTestGoFiles"],
                f"unexpected frozen test variant profile: {name}")
        expected[name] = (p["name"], "", False, sorted(p["GoFiles"]))
        expected[name + " [" + name + ".test]"] = (
            p["name"], name, False, sorted(p["GoFiles"] + p["TestGoFiles"]))
        expected[name + ".test"] = ("main", "", True, [])
    require(set(actual) == set(expected), "local compile variant set mismatch")
    known = set(actual) | standard
    for name, (pkg, for_test, generated, files) in expected.items():
        v = actual[name]
        require((v["name"], v["for_test"], v["generated_testmain"], v["files"]) ==
                (pkg, for_test, generated, files), f"compile variant file/identity mismatch: {name}")
        require(set(v["imports"]) <= known, f"unbound import in {name}")


def audit(stage, root):
    tag, commit, tree, count = SOURCES[stage]
    root = root.resolve(strict=True)
    records = inventory(root, commit, tree)
    env = {**os.environ, **BUILD_ENV}
    # A caller's custom Go root could select unrelated standard-library
    # sources. Use the trusted toolchain's own default root.
    env.pop("GOROOT", None)
    version = run(root, "go", "env", "GOVERSION", env=env).decode().strip()
    require(version == "go1.27.4", "Go version mismatch")
    observed = json.loads(run(root, "go", "env", "-json", *TARGET, env=env))
    require(observed == TARGET, "target mismatch")
    packages = list(objects(run(root, "go", "list", "-mod=readonly", "-json", "./...", env=env)))
    require(len(packages) == count, "active package count differs from frozen baseline")
    normalized = classify(root, records, packages)
    module_rows = list(objects(run(root, "go", "list", "-mod=readonly", "-m", "-json", "all", env=env)))
    require(len(module_rows) == 1 and module_rows[0].get("Main") is True and
            module_rows[0]["Path"] == MODULE and module_rows[0].get("GoVersion") == "1.27",
            "unexpected module graph")
    deps = list(objects(run(root, "go", "list", "-mod=readonly", "-deps", "-test", "-json", "./...", env=env)))
    names = {p["import_path"] for p in normalized}
    file_roles = {p: v["role"] for p, v in records.items()}
    variants = []
    standard = set()
    testmains = set()
    for row in deps:
        name = row["ImportPath"]
        if row.get("Standard"):
            standard.add(name)
            continue
        require(row.get("Module", {}).get("Main") is True, f"unexpected external dependency: {name}")
        # The generated testmain is identified by go list, not by a
        # filename in the Git tree. G3 must prove actual recipe equivalence.
        generated = name.endswith(".test") and row.get("Name") == "main" and not row.get("ForTest")
        if generated:
            target = name[:-5]
            require(target in names and target not in testmains, f"unexpected testmain: {name}")
            testmains.add(target)
            files = []
        else:
            files = sorted(local_file(root, row, f) for f in row.get("GoFiles", []))
            require(all(file_roles.get(f) in ("go-source", "internal-test", "external-test")
                        for f in files), f"unclassified compile input in {name}")
        variants.append({"import_path": name, "name": row["Name"], "for_test": row.get("ForTest", ""),
                         "generated_testmain": generated, "files": files,
                         "imports": sorted(set(row.get("Imports", []))),
                         "import_map": row.get("ImportMap", {})})
    expected_testmains = {p["import_path"] for p in normalized if p["TestGoFiles"] or p["XTestGoFiles"]}
    require(testmains == expected_testmains, "missing or extra testmain")
    verify_variants(normalized, variants, standard)
    helper = None
    if HELPER in records:
        explicit = list(objects(run(root, "go", "list", "-mod=readonly", "-json",
                                    "./stages/stage05/testdata", env=env)))
        require(len(explicit) == 1, "fixture tool package not proven")
        row = explicit[0]
        require(row["Name"] == "main" and row["ImportPath"] not in names and
                [local_file(root, row, f) for f in row.get("GoFiles", [])] == [HELPER],
                "fixture tool exclusion mismatch")
        helper = {"path": HELPER, "explicit_import_path": row["ImportPath"],
                  "name": row["Name"], "in_default_module_packages": False}
    # Recheck source after metadata collection; no mutations to the pinned tree.
    require(inventory(root, commit, tree).keys() == records.keys(), "source drift")
    return {
        "format": "forgelab-g2-frozen-source-inventory-v1", "stage": stage,
        "repository": "bruceblink/go-sqldb", "tag": tag, "commit": commit, "tree": tree,
        "go_version": version, "target": TARGET, "build_tags": [],
        "module": MODULE, "language": "go1.27", "external_modules": [],
        "files": sorted(records.values(), key=lambda x: x["path"]), "packages": normalized,
        "dependency_records": len(deps), "standard_import_paths": sorted(standard),
        "local_compile_variants": sorted(variants, key=lambda x: x["import_path"]),
        "historical_fixture_tool": helper,
        "license_in_frozen_tree": False, "registration": "BLOCKED_PENDING_G2_GATES",
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", choices=(*SOURCES, "tree-only"))
    parser.add_argument("checkout", type=Path)
    parser.add_argument("--commit", help="fixed full commit SHA for tree-only verification")
    parser.add_argument("--tree", help="fixed full tree SHA for tree-only verification")
    args = parser.parse_args()
    try:
        if args.stage == "tree-only":
            require(all(isinstance(v, str) and re.fullmatch(r"[0-9a-f]{40}", v)
                        for v in (args.commit, args.tree)), "tree-only requires full commit and tree SHA")
            records = inventory(args.checkout.resolve(strict=True), args.commit, args.tree)
            print(f"FIXED GIT TREE PASS: {len(records)} tracked regular files; {args.commit}")
        else:
            require(args.commit is None and args.tree is None, "stage identity is fixed; overrides prohibited")
            result = audit(args.stage, args.checkout)
            print(json.dumps(result, ensure_ascii=True, sort_keys=True, indent=2))
    except (AuditError, OSError, ValueError, KeyError, subprocess.TimeoutExpired) as e:
        print(f"G2 INVENTORY BLOCKED: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
