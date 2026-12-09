#!/usr/bin/env python3
"""G3 developer-side graph/recipe stage of the common Module Builder.

Inputs are reviewed, byte-bound source directories, not user run requests.
Capture Go's real test variants and generated testmain files. This stage
does not publish a bundle, Manifest, Registry, or host-built experiment binary.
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
import tempfile

TARGET = {"GOOS": "linux", "GOARCH": "arm64", "GOARM64": "v8.0", "CGO_ENABLED": "0"}
ENV = {**TARGET, "GOTOOLCHAIN": "local", "GOWORK": "off", "GOENV": "off",
       "GOFLAGS": "", "GOEXPERIMENT": "", "GOPROXY": "off", "GOSUMDB": "off",
       "GOPRIVATE": "", "GONOPROXY": "none", "GONOSUMDB": "none", "GOVCS": "*:off"}
MAX_FILE = 32 * 1024**2
MAX_TOTAL = 256 * 1024**2
UNSUPPORTED = ("CgoFiles", "CFiles", "CXXFiles", "MFiles", "HFiles", "FFiles",
               "SFiles", "SwigFiles", "SwigCXXFiles", "SysoFiles", "EmbedFiles",
               "TestEmbedFiles", "XTestEmbedFiles", "InvalidGoFiles", "IgnoredOtherFiles")
COMPONENT = re.compile(r"^[A-Za-z0-9._-]+$")
IMPORT = re.compile(r"^[A-Za-z0-9._/-]+$")
TEST = re.compile(r"^Test[A-Za-z0-9_]+$")


def require(ok, message):
    if not ok:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def digest_text(value):
    return sha(value.encode("ascii"))


def path_ok(path):
    require(isinstance(path, str) and 0 < len(path) <= 512
            and all(COMPONENT.fullmatch(p) and p not in (".", "..")
                    and not p.endswith(".") for p in path.split("/")),
            "unsafe source path: " + str(path))
    return path


def import_ok(value):
    require(isinstance(value, str) and IMPORT.fullmatch(value)
            and all(p not in ("", ".", "..") for p in value.split("/")),
            "unsupported import identity: " + str(value))
    return value


def unique_map(rows, key):
    result = {}
    for row in rows:
        name = row[key]
        require(name not in result, "duplicate identity: " + name)
        result[name] = row
    return result


def read_file(path):
    st = path.lstat()
    require(stat.S_ISREG(st.st_mode) and st.st_size <= MAX_FILE,
            "nonregular or oversized file: " + path.name)
    return path.read_bytes()


def read_inventory(root, descriptor):
    require(set(descriptor) == {"module_path", "language", "mod_mode", "files"},
            "invalid reviewed build input fields")
    import_ok(descriptor["module_path"])
    require(re.fullmatch(r"go1\.[0-9]+", descriptor["language"])
            and descriptor["mod_mode"] in ("readonly", "vendor"), "invalid build input")
    records = unique_map(descriptor["files"], "path")
    require(0 < len(records) <= 4096, "input count limit")
    names, lower = set(), {}
    for parent, dirs, files in os.walk(root, followlinks=False):
        parent = Path(parent)
        for name in dirs + files:
            p = parent / name
            rel = path_ok(p.relative_to(root).as_posix())
            require(rel.lower() not in lower, "case collision: " + rel)
            lower[rel.lower()] = rel
            require(stat.S_ISDIR(p.lstat().st_mode) if name in dirs
                    else stat.S_ISREG(p.lstat().st_mode), "nonregular input: " + rel)
        names.update((parent / n).relative_to(root).as_posix() for n in files)
    require(names == set(records), "reviewed source file set differs")
    require(all(type(r["bytes"]) is int and 0 <= r["bytes"] <= MAX_FILE for r in records.values())
            and sum(r["bytes"] for r in records.values()) <= MAX_TOTAL, "input byte budget")
    data = {}
    for name, row in records.items():
        path_ok(name)
        role = row["role"]
        require(role in ("source", "fixture", "vendor", "excluded"), "unknown input role")
        keys = {"path", "bytes", "sha256", "role"} | ({"reason"} if role == "excluded" else set())
        require(set(row) == keys and (role != "excluded" or bool(row["reason"].strip())),
                "missing reviewed exclusion reason")
        require((role == "vendor") == name.startswith("vendor/"),
                "vendor role/path mismatch: " + name)
        raw = read_file(root / name)
        require(type(row["bytes"]) is int and len(raw) == row["bytes"]
                and sha(raw) == row["sha256"], "input bytes differ: " + name)
        data[name] = raw
    require(sum(map(len, data.values())) <= MAX_TOTAL, "input byte budget")
    require(records.get("go.mod", {}).get("role") == "source", "missing fixed go.mod")
    require("go.sum" not in records or records["go.sum"]["role"] == "source",
            "go.sum must remain a source record")
    return records, data


def objects(raw):
    s = raw.decode("utf-8")
    decoder = json.JSONDecoder()
    i = 0
    rows = []
    while i < len(s):
        if s[i].isspace():
            i += 1
            continue
        row, i = decoder.raw_decode(s, i)
        require(isinstance(row, dict) and not row.get("Error") and not row.get("Incomplete")
                and not row.get("DepsErrors"), "incomplete Go metadata")
        rows.append(row)
    return rows


def run(root, env, *args):
    p = subprocess.run(args, cwd=root, env=env, capture_output=True, timeout=180)
    require(p.returncode == 0, "Go metadata failed: " + p.stderr.decode("utf-8", "replace")[-1200:])
    return p.stdout


def names(row, field):
    values = row.get(field, [])
    require(isinstance(values, list) and all(isinstance(v, str) for v in values)
            and len(values) == len(set(values)), "invalid/duplicate " + field)
    return values


def imported_paths(row):
    # go list combines ordinary and internal-test imports and can repeat the
    # same resolved identity. Normalize only this trusted metadata, not a
    # declared Manifest collection. Distinct provider conflicts still fail.
    values = row.get("Imports", [])
    require(isinstance(values, list) and all(isinstance(v, str) for v in values),
            "invalid Go import metadata")
    return sorted(set(values))


def relative_files(root, row, field):
    directory = Path(row["Dir"]).resolve()
    require(directory == root or root in directory.parents, "package outside module snapshot")
    prefix = directory.relative_to(root)
    out = []
    for name in names(row, field):
        require("/" not in name and "\\" not in name, "nonlocal Go source")
        out.append(path_ok((prefix / name).as_posix()))
    return sorted(out)


def topological(edges):
    remaining = {k: set(v) for k, v in edges.items()}
    require(all(v <= remaining.keys() for v in remaining.values()), "unbound graph edge")
    order = []
    while remaining:
        ready = sorted(k for k, v in remaining.items() if not v)
        require(ready, "dependency cycle")
        k = ready[0]
        order.append(k)
        del remaining[k]
        for v in remaining.values():
            v.discard(k)
    return order


def compiler_imports(row, local, archives):
    # Go Imports already contains resolved test variant identities. Invert only
    # explicit ImportMap entries; never guess by stripping the bracket suffix.
    observed = imported_paths(row)
    mapping = row.get("ImportMap", {})
    require(isinstance(mapping, dict) and all(isinstance(v, str) for v in mapping.values()),
            "invalid ImportMap")
    inverse = {}
    for original, resolved in mapping.items():
        import_ok(original)
        require(resolved in observed and resolved not in inverse, "ambiguous/stale ImportMap")
        inverse[resolved] = original
    bindings = []
    for resolved in observed:
        original = import_ok(inverse.get(resolved, resolved))
        if resolved in local:
            unit = local[resolved]
            require(unit["kind"] != "testmain" and unit["compiler_path"] == original,
                    "unsupported compiler import remapping")
            provider, target = "unit", unit["id"]
        elif resolved == "unsafe":
            require(original == resolved, "unsupported builtin remapping")
            provider, target = "builtin", resolved
        else:
            require(resolved in archives and original == resolved, "unbound archive import: " + resolved)
            provider, target = "archive", resolved
        bindings.append(dict(import_path=original, provider=provider, target=target))
    unique_map(bindings, "import_path")
    return sorted(bindings, key=lambda x: x["import_path"])


def cfg(bindings, archives):
    lines = []
    for name, (provider, target) in sorted(bindings.items()):
        if provider == "unit":
            path = "/tmp/forgelab/out/" + digest_text(target) + ".a"
        else:
            path = "/tmp/forgelab/input/" + archives[target]["file"]
        lines.append("packagefile " + name + "=" + path + "\n")
    return "".join(lines)


def link_bindings(main, units, archives):
    bound, seen = {}, set()
    def bind(name, provider, target):
        value = (provider, target)
        require(name not in bound or bound[name] == value, "link identity conflict: " + name)
        bound[name] = value
    def archive(name):
        if name == "unsafe":
            return
        require(name in archives, "unbound link archive: " + name)
        bind(name, "archive", name)
        if ("archive", name) in seen:
            return
        seen.add(("archive", name))
        for dep in archives[name]["imports"]:
            archive(dep)
    def visit(uid):
        if ("unit", uid) in seen:
            return
        seen.add(("unit", uid))
        for b in units[uid]["imports"]:
            name, provider, target = b["import_path"], b["provider"], b["target"]
            if provider == "builtin":
                continue
            bind(name, provider, target)
            if provider == "archive":
                archive(target)
            else:
                visit(target)
    visit(main)
    archive("runtime")
    return bound


def testmain_checks(raw):
    # This is a strict reader of the pinned Go-generated test table, not a
    # source-code test-discovery regex. The tool generates the entry functions.
    text = raw.decode("utf-8")
    require(text.lstrip("\n").startswith("// Code generated by 'go test'. DO NOT EDIT.")
            and "testing.MainStart(testdeps.TestDeps{}, tests, benchmarks, fuzzTargets, examples)" in text,
            "unexpected generated testmain template")
    def table(name, kind):
        found = re.findall(r"(?m)^var " + name + r" = \[\]testing\." + kind
                           + r"\{\n(.*?)^\}", text, re.S | re.M)
        require(len(found) == 1, "missing generated test table: " + name)
        return found[0].strip()
    checks = []
    for line in table("tests", "InternalTest").splitlines():
        if not line.strip():
            continue
        match = re.fullmatch(r'\s*\{"(Test[A-Za-z0-9_]+)",\s*_(?:test|xtest)\.(Test[A-Za-z0-9_]+)\},\s*', line)
        require(match and match[1] == match[2], "unsupported generated test entry")
        checks.append(match[1])
    require(checks and len(set(checks)) == len(checks), "empty or duplicate top-level tests")
    for name, kind in (("benchmarks", "InternalBenchmark"), ("fuzzTargets", "InternalFuzzTarget"),
                       ("examples", "InternalExample")):
        require(not table(name, kind), "unsupported special test table: " + name)
    return sorted(checks)


def build(snapshot, descriptor, records, env, payloads=None):
    module = descriptor["module_path"]
    mode = "-mod=" + descriptor["mod_mode"]
    main = json.loads(run(snapshot, env, "go", "list", mode, "-m", "-json"))
    require(main.get("Main") is True and main["Path"] == module
            and "go" + main["GoVersion"] == descriptor["language"], "main module identity differs")
    ordinary = unique_map(objects(run(snapshot, env, "go", "list", mode, "-json", "./...")), "ImportPath")
    deps = unique_map(objects(run(snapshot, env, "go", "list", mode, "-deps", "-test",
                                  "-export", "-trimpath", "-json", "./...")), "ImportPath")
    packages, local, used, expected_exclusions = [], {}, set(), set()
    cache = Path(run(snapshot, env, "go", "env", "GOCACHE").decode().strip()).resolve()
    def cache_bytes(name):
        p = Path(name)
        require(p.is_absolute() and cache in p.resolve().parents, "generated file outside Go cache")
        return read_file(p)
    for name, row in sorted(ordinary.items()):
        import_ok(name)
        require(name == module or name.startswith(module + "/"), "package outside module")
        require(row.get("Module", {}).get("Main") is True and row["Name"] not in ("main", "_")
                and not any(row.get(k) for k in UNSUPPORTED), "unsupported local package: " + name)
        directory = Path(row["Dir"]).resolve().relative_to(snapshot).as_posix()
        expected_dir = name[len(module):].lstrip("/") or "."
        require(directory == expected_dir, "package directory/identity mismatch")
        package = dict(import_path=name, name=row["Name"],
                       dir="src" if directory == "." else "src/" + directory)
        for field, key in (("GoFiles", "go_files"), ("TestGoFiles", "test_files"), ("XTestGoFiles", "xtest_files")):
            files = relative_files(snapshot, row, field)
            require(not used.intersection(files)
                    and all(records.get(f, {}).get("role") == "source" for f in files),
                    "unreviewed or multiply classified active file")
            used.update(files)
            package[key] = ["src/" + f for f in files]
        require(package["go_files"], "no active ordinary Go files")
        ignored = relative_files(snapshot, row, "IgnoredGoFiles")
        require(all(records.get(f, {}).get("role") == "excluded" for f in ignored),
                "unreviewed build constraint exclusion")
        expected_exclusions.update(ignored)
        packages.append(package)
        def unit(raw_id, kind, prefix, compiler, files):
            uid = prefix + ":" + name
            local[raw_id] = dict(id=uid, kind=kind, package=name, compiler_path=compiler,
                                 files=sorted(files), imports=[], importcfg="recipe/" + digest_text(uid) + ".importcfg")
        unit(name, "package", "pkg", name, package["go_files"])
        if package["test_files"]:
            unit(name + " [" + name + ".test]", "internal_test", "itest", name,
                 package["go_files"] + package["test_files"])
        if package["xtest_files"]:
            unit(name + "_test [" + name + ".test]", "external_test", "xtest", name + "_test",
                 package["xtest_files"])
        if package["test_files"] or package["xtest_files"]:
            unit(name + ".test", "testmain", "main", "main",
                 ["recipe/" + digest_text("main:" + name) + ".go"])
    require(0 < len(packages) <= 256 and len(local) <= 1024, "package/unit budget")
    for f, r in records.items():
        if r["role"] == "source":
            require(f in used or f in ("go.mod", "go.sum"), "unclassified source: " + f)
        if r["role"] == "fixture":
            require("testdata" in PurePosixPath(f).parts[:-1], "fixture outside testdata: " + f)
        if r["role"] == "excluded" and f.endswith(".go"):
            require(f in expected_exclusions or "testdata" in PurePosixPath(f).parts[:-1],
                    "unproven Go exclusion: " + f)
    actual_local = {k for k, r in deps.items() if r.get("Module", {}).get("Main") is True}
    require(actual_local == set(local), "unknown or missing local compile variant")
    archives, archive_records, vendor_used = {}, {}, set()
    for name, row in sorted(deps.items()):
        if name in local or name == "unsafe":
            continue
        import_ok(name)
        if row.get("Standard"):
            kind, mod, version = "std", "std", "go1.27.4"
        else:
            info = row.get("Module", {})
            require(descriptor["mod_mode"] == "vendor" and info.get("Path")
                    and re.fullmatch(r"v[0-9]+\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.+-]+)?", info.get("Version", ""))
                    and not info.get("Replace") and (name == info["Path"] or name.startswith(info["Path"] + "/"))
                    and not any(row.get(k) for k in UNSUPPORTED), "unsupported external dependency: " + name)
            kind, mod, version = "module", info["Path"], info["Version"]
            for field in ("GoFiles", "IgnoredGoFiles"):
                for f in relative_files(snapshot, row, field):
                    require(records.get(f, {}).get("role") == "vendor" and f.startswith("vendor/" + name + "/"),
                            "unreviewed vendor source")
                    vendor_used.add(f)
        archive_path = "deps/" + digest_text(name) + ".a"
        raw = cache_bytes(row["Export"])
        require(raw.startswith(b"!<arch>\n"), "not an actual Go archive")
        archives[name] = dict(import_path=name, kind=kind, module_path=mod, version=version,
                              file=archive_path, imports=imported_paths(row))
        archive_records[name] = dict(path=archive_path, bytes=len(raw), sha256=sha(raw), role="archive")
        if payloads is not None:
            payloads[archive_path] = raw
    require(all(not f.endswith(".go") or r["role"] != "vendor" or f in vendor_used
                for f, r in records.items()), "unclassified vendor Go file")
    require("runtime" in archives and deps.get("unsafe", {}).get("Standard") is True, "missing runtime/builtin")
    topological({k: [p for p in a["imports"] if p != "unsafe"] for k, a in archives.items()})
    recipes, targets = {}, []
    pkg_index = unique_map(packages, "import_path")
    for raw_id, u in local.items():
        row = deps[raw_id]
        package = pkg_index[u["package"]]
        expected_name = "main" if u["kind"] == "testmain" else package["name"] + ("_test" if u["kind"] == "external_test" else "")
        expected_for_test = u["package"] if u["kind"] in ("internal_test", "external_test") else ""
        require(row["Name"] == expected_name and row.get("ForTest", "") == expected_for_test,
                "variant package identity differs: " + raw_id)
        if u["kind"] == "testmain":
            files = names(row, "GoFiles")
            require(len(files) == 1, "unexpected testmain file set")
            raw = cache_bytes(files[0])
            checks = testmain_checks(raw)
            recipes[u["files"][0]] = raw.decode("utf-8")
            targets.append(dict(package=u["package"], main_unit=u["id"],
                                linkcfg="recipe/" + digest_text(u["id"]) + ".linkcfg", checks=checks))
        else:
            require(not any(row.get(k) for k in UNSUPPORTED)
                    and ["src/" + f for f in relative_files(snapshot, row, "GoFiles")] == u["files"],
                    "variant source selection differs: " + raw_id)
        u["imports"] = compiler_imports(row, local, archives)
    units = unique_map(local.values(), "id")
    order = topological({uid: [b["target"] for b in u["imports"] if b["provider"] == "unit"]
                         for uid, u in units.items()})
    for u in units.values():
        recipes[u["importcfg"]] = cfg({b["import_path"]: (b["provider"], b["target"])
                                       for b in u["imports"] if b["provider"] != "builtin"}, archives)
    for target in targets:
        recipes[target["linkcfg"]] = cfg(link_bindings(target["main_unit"], units, archives), archives)
    require(sum(len(t["checks"]) for t in targets) <= 512, "test check budget")
    source_records = [{"path": "src/" + r["path"], "bytes": r["bytes"],
                       "sha256": r["sha256"], "role": r["role"]}
                      for r in sorted(records.values(), key=lambda r: r["path"])
                      if r["role"] in ("source", "fixture")]
    projection = {"module_path": module, "files": [{k: r[k] for k in ("path", "bytes", "sha256")}
                                                     for r in source_records]}
    base_digest = sha(json.dumps(projection, sort_keys=True, separators=(",", ":"),
                                 ensure_ascii=True).encode("ascii"))
    recipe_records = [dict(path=p, bytes=len(s.encode("utf-8")), sha256=sha(s.encode("utf-8")), role="recipe")
                      for p, s in sorted(recipes.items())]
    require(len(source_records) + len(archive_records) + len(recipe_records) <= 4096, "partial file count budget")
    require(all(r["bytes"] <= MAX_FILE for r in recipe_records), "recipe file budget")
    source_bytes = sum(r["bytes"] for r in source_records)
    archive_bytes = sum(r["bytes"] for r in archive_records.values())
    recipe_bytes = sum(r["bytes"] for r in recipe_records)
    require(source_bytes + archive_bytes + recipe_bytes <= MAX_TOTAL, "partial expanded budget exceeded")
    return dict(format="forgelab-g3-graph-stage-v1", module_path=module,
                language=descriptor["language"], target=TARGET, go_version="go1.27.4",
                reviewed_inputs=[records[k] for k in sorted(records)],
                source_records=source_records, base_module_sha256=base_digest,
                recipe_records=recipe_records, packages=packages,
                compile_units=[units[k] for k in sorted(units)],
                compile_order=order, archives=[archives[k] for k in sorted(archives)],
                archive_records=[archive_records[k] for k in sorted(archive_records)],
                test_targets=sorted(targets, key=lambda t:t["package"]), recipes=recipes,
                source_bytes=source_bytes, archive_bytes=archive_bytes, recipe_bytes=recipe_bytes,
                bundle="NOT_BUILT", registration="NOT_RUN", guest_acceptance="NOT_RUN")


def generate(root, descriptor, *, payloads=None):
    root = Path(root).resolve(strict=True)
    records, data = read_inventory(root, descriptor)
    require(payloads is None or (type(payloads) is dict and not payloads),
            "materialization requires an empty output dictionary")
    staged = {} if payloads is not None else None
    env = {**os.environ, **ENV}
    env.pop("GOROOT", None)
    require(run(root, env, "go", "env", "GOVERSION").strip() == b"go1.27.4", "wrong Go version")
    require(json.loads(run(root, env, "go", "env", "-json", *TARGET)) == TARGET, "wrong Go target")
    with tempfile.TemporaryDirectory(prefix="forgelab-g3-module-") as tmp:
        snapshot = Path(tmp).resolve() / "module"
        snapshot.mkdir()
        for f, raw in data.items():
            dest = snapshot / f
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(raw)
        result = build(snapshot, descriptor, records, env, staged)
        require(read_inventory(snapshot, descriptor)[1] == data, "Go changed fixed snapshot")
    require(read_inventory(root, descriptor)[1] == data, "source changed during graph generation")
    if staged is not None:
        for row in result["source_records"]:
            staged[row["path"]] = data[row["path"].removeprefix("src/")]
        staged.update({path: value.encode("utf-8") for path, value in result["recipes"].items()})
        expected = unique_map(result["source_records"] + result["archive_records"]
                              + result["recipe_records"], "path")
        require(set(staged) == set(expected) and all(len(raw) == expected[p]["bytes"]
                and sha(raw) == expected[p]["sha256"] for p, raw in staged.items()),
                "materialized graph bytes differ")
        payloads.update(staged)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("module", type=Path)
    parser.add_argument("reviewed_inventory", type=Path)
    a = parser.parse_args()
    try:
        print(json.dumps(generate(a.module, json.loads(a.reviewed_inventory.read_bytes())),
                         sort_keys=True, ensure_ascii=True, indent=2))
    except (OSError, KeyError, TypeError, ValueError, subprocess.TimeoutExpired) as exc:
        print("G3 GRAPH BLOCKED: " + str(exc), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
