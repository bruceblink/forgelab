#!/usr/bin/env python3
"""Verify the frozen platform environment, not acceptance of Runner v2.

No environment downloads, mutations or execution of experiment code. Static
checks compare the lock with the contract schema, build pins and dependency
files. CI profiles additionally measure the installed build/test tools.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
LOCK = "runner/platform-environment.lock.json"


class Drift(ValueError):
    pass


def require(ok, detail):
    if not ok:
        raise Drift(detail)


def same(actual, expected, name):
    require(actual == expected, f"{name}: expected {expected!r}, got {actual!r}")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def pairs(items):
    result = {}
    for k, v in items:
        require(k not in result, f"duplicate JSON member: {k}")
        result[k] = v
    return result


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=pairs)


def run(root, *argv, env=None):
    return subprocess.check_output(argv, cwd=root, env=env, stderr=subprocess.STDOUT,
                                   timeout=45, text=True).strip()


def literal(text, pattern, label):
    values = re.findall(pattern, text, re.M)
    require(len(values) == 1, f"{label}: expected one literal")
    return values[0]


def verify_static(root):
    lock = read_json(root / LOCK)
    same(lock["schema_version"], 1, "environment lock schema")
    require(re.fullmatch(r"[0-9a-f]{40}", lock["reference_commit"]), "invalid reference commit")
    r, b, deps = (lock[k] for k in ("runtime", "build", "dependencies"))
    same(r["engine"], "unkernel", "user execution engine")
    same(b["go_version"], r["go_version"], "host/Guest Go version")
    require(re.fullmatch(r"[0-9a-f]{64}", b["node_linux_x64_archive_sha256"]), "invalid Node archive digest")
    require(re.fullmatch(r"3\.14\.[0-9]+", b["python_version"]), "Python 3.14 patch pin required")
    require("python_review_version" not in b and "python_offline_version" not in b, "obsolete split Python pins")
    same((root / ".python-version").read_text(), b["python_version"] + "\n", "local Python pin")
    schema = read_json(root / "runner/contract/schema/manifest.schema.json")
    props, defs = schema["properties"], schema["$defs"]
    request = read_json(root / "runner/contract/schema/request.schema.json")["properties"]
    same(props["schema_version"]["const"], r["manifest_schema_version"], "Manifest version")
    same(props["canonicalization"]["const"], r["canonicalization"], "canonicalization")
    same(request["contract_version"]["const"], r["contract_version"], "Runner version")
    tool = defs["toolchain"]["properties"]
    for field, key in (("version", "go_version"), ("target", "target"), ("goarm64", "goarm64"),
                       ("cgo_enabled", "cgo_enabled"), ("distribution_sha256", "go_distribution_sha256")):
        same(tool[field]["const"], r[key], "Manifest toolchain." + field)
    unkernel = defs["unkernel"]["properties"]
    for field, key in (("release", "unkernel_release"), ("kernel_sha256", "kernel_sha256"),
                       ("distribution_sha256", "unkernel_distribution_sha256")):
        same(unkernel[field]["const"], r[key], "Manifest Unkernel." + field)
    limits = defs["limits"]["properties"]
    for k in ("memory_mib", "cpus", "output_bytes"):
        same(limits[k]["const"], r[k], "Manifest limit." + k)
    for shape in (limits["timeout_ms"], request["timeout_ms"]):
        same(shape["minimum"], r["timeout_ms_min"], "timeout minimum")
        same(shape["maximum"], r["timeout_ms_max"], "timeout maximum")
    same(limits["expanded_bytes"]["maximum"], r["expanded_bytes_max"], "expanded bytes")
    artifact = defs["artifact"]["properties"]
    same(artifact["bytes"]["maximum"], r["compressed_bytes_max"], "compressed bytes")
    same(artifact["chunks"]["maxItems"], r["chunk_count_max"], "chunk count")
    same(artifact["chunks"]["items"]["properties"]["bytes"]["maximum"], r["chunk_bytes_max"], "chunk bytes")
    same(props["editable_files"]["maxItems"], r["edit_files_max"], "editable files")
    same(request["edits"]["maxItems"], r["edit_files_max"], "request edit files")

    # Check the actual single reference asset builder. It pins both
    # source distributions and delegates target construction to the common Builder.
    browser = (root / "scripts/build-browser-assets.sh").read_text()
    for field, key in (("release", "unkernel_release"), ("tar_sha", "unkernel_distribution_sha256"),
                       ("kernel_sha", "kernel_sha256"), ("sha", "go_distribution_sha256")):
        same(literal(browser, rf"^{field}=([A-Za-z0-9_.-]+)$", field), r[key], "browser builder " + field)
    require(f"https://go.dev/dl/{r['go_version']}.linux-arm64.tar.gz" in browser, "Go ARM64 archive URL drift")
    os_name, arch = r["target"].split("/")
    same(literal(browser, r'= (go[0-9.]+) \]', "Go guard"), r["go_version"], "Go guard")
    for var, expected in (("GOOS", os_name), ("GOARCH", arch), ("GOARM64", r["goarm64"]),
                          ("CGO_ENABLED", str(int(r["cgo_enabled"]))), ("GOTOOLCHAIN", "local")):
        values = re.findall(rf"(?<![A-Za-z_]){var}=([A-Za-z0-9_.-]+)(?=\s|$)", browser)
        require(values and all(v == expected for v in values), "browser " + var + " drift")
    require("runner/builder/reviewed_inputs.py" in browser and "scripts/stage-runner-assets.mjs" in browser
            and "scripts/install-runner-assets.py" in browser, "missing common v2 builder")
    require("go test " not in browser and "fixture.test" not in browser and "build-go-lab" not in browser,
            "legacy executable builder")

    package = read_json(root / "web/package.json")
    same(package["packageManager"], "pnpm@" + b["pnpm_version"], "package manager")
    for name in ("playwright", "@playwright/test"):
        same(package["devDependencies"][name], b["playwright_js_version"], name)
    package.pop("scripts", None)  # migration may replace commands, not dependencies
    payload = json.dumps(package, sort_keys=True, ensure_ascii=True, separators=(",", ":")).encode("ascii")
    same(sha(payload), deps["web_package_without_scripts_sha256"], "web package definition (excluding scripts)")
    required = {"web/pnpm-lock.yaml", "web/pnpm-workspace.yaml", "runner/contract/tools/requirements-g1.txt"}
    same(set(deps["files"]), required, "frozen dependency file set")
    for path, digest in deps["files"].items():
        same(sha((root / path).read_bytes()), digest, path)

    for path in (".github/workflows/ci.yml", ".github/workflows/browser-runtime.yml"):
        content = (root / path).read_text()
        nodes = re.findall(r'^\s+node-version:\s*["\']?([0-9.]+)["\']?\s*$', content, re.M)
        gos = re.findall(r'^\s+go-version:\s*["\']?([0-9.]+)["\']?\s*$', content, re.M)
        pythons = [value.strip().strip("\"'") for value in re.findall(
            r"^\s+python-version:[ \t]*([^\n]*)$", content, re.M)]
        require(nodes and all(v == b["node_version"] for v in nodes), f"{path}: Node pin drift")
        require(gos and all("go" + v == b["go_version"] for v in gos), f"{path}: Go pin drift")
        count = 2 if path.endswith("/ci.yml") else 1
        same(pythons, [b["python_version"]] * count, path + " Python pin")
        require("pnpm install --frozen-lockfile" in content, path + ": unlocked pnpm installation")
    offline = (root / "tests/run-offline-regression.sh").read_text()
    same(literal(offline, r"playwright==([0-9.]+)", "offline Playwright pin"),
         b["playwright_python_version"], "offline Playwright pin")
    return lock


# One specifically approved, versioned migration. No generic bypass flag.
# The three hashes/identities below authorize only the reviewed old->new
# lock bytes on the precise main baseline, not arbitrary future edits.
PYTHON_31411_BASE = "cdc5c5f9e9ea62b8728b9717c67d56f361b338e9"
PYTHON_31411_FROM = "5494f60348e8330634ed22a81110039f1ed9d5c60b265e767d97305bf370370f"
PYTHON_31411_TO = "17675290a0f4f21c527984073c1db094bcaf7466c3003ff28b684ce817bcc144"


def verify_lock_transition(previous, current, base):
    if sha(previous) == sha(current):
        return
    require(base == PYTHON_31411_BASE
            and sha(previous) == PYTHON_31411_FROM
            and sha(current) == PYTHON_31411_TO, "immutable environment lock")
    before, after = json.loads(previous), json.loads(current)
    expected = json.loads(previous)
    del expected["build"]["python_review_version"]
    del expected["build"]["python_offline_version"]
    expected["build"]["python_version"] = "3.14.11"
    expected["environment_id"] = "forgelab-go-arm64-20261210-python31411"
    expected["reference_commit"] = PYTHON_31411_BASE
    expected["dependencies"]["files"]["runner/contract/tools/requirements-g1.txt"] = "e488a03a0a5fd5ac0bffb48da2b3256bd80e6c01770f977a642ce02acdec4293"
    same(after, expected, "approved Python-only lock transition")
    same(after["runtime"], before["runtime"], "unchanged runtime identity")


def verify_base(root, lock, base):
    """No ordinary PR may rewrite an existing environment identity.

    Only the initial baseline PR can add the lock to its reviewed reference.
    A later intentional environment change requires an explicit, reviewed
    versioned maintenance decision, not a runtime switch or bypass flag.
    """
    require(re.fullmatch(r"[0-9a-f]{40}", base), "invalid PR base commit")
    run(root, "git", "cat-file", "-e", base + "^{commit}")
    entry = run(root, "git", "ls-tree", base, "--", LOCK)
    if not entry:
        same(base, lock["reference_commit"], "initial freeze base")
    else:
        previous = subprocess.check_output(["git", "show", base + ":" + LOCK], cwd=root, timeout=45)
        verify_lock_transition(previous, (root / LOCK).read_bytes(), base)


def verify_live(root, lock, profile, assets=False, chromium=False):
    r, b = lock["runtime"], lock["build"]
    if profile in ("review", "browser"):
        same(run(root, "go", "env", "GOVERSION", env={**os.environ, "GOTOOLCHAIN": "local"}),
             b["go_version"], "installed Go")
    if profile != "static":
        same(run(root, "node", "--version"), "v" + b["node_version"], "installed Node")
    if profile in ("web", "browser"):
        same(run(root / "web", "pnpm", "--version"), b["pnpm_version"], "installed pnpm")
    same(".".join(map(str, sys.version_info[:3])), b["python_version"], "installed Python")
    same(sys.version_info.releaselevel, "final", "stable Python release")
    if assets:
        path = root / "web/public/vendor/unkernel/unkernel.wasm"
        same(sha(path.read_bytes()), r["kernel_sha256"], "actual Unkernel WASM")
    if chromium:
        # Read the installed package's browser metadata and the actual
        # executable, not just a browser version string from a manifest.
        script = """
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const pw=require('playwright');
const pp=require.resolve('playwright/package.json');
const core=require.resolve('playwright-core/package.json',{paths:[pp]});
const browsers=JSON.parse(fs.readFileSync(path.join(path.dirname(core),'browsers.json'),'utf8')).browsers;
const result={
  playwright:require(pp).version,
  test:require('@playwright/test/package.json').version,
  browsers:browsers.filter(b=>['chromium','chromium-headless-shell'].includes(b.name)),
  executable_version:cp.execFileSync(pw.chromium.executablePath(),['--version'],{encoding:'utf8',timeout:15000}).trim()
};
console.log(JSON.stringify(result));
"""
        info = json.loads(run(root / "web", "node", "-e", script))
        same(info["playwright"], b["playwright_js_version"], "installed playwright")
        same(info["test"], b["playwright_js_version"], "installed playwright test")
        same(sorted(x["name"] for x in info["browsers"]), ["chromium", "chromium-headless-shell"], "browser set")
        for item in info["browsers"]:
            same(item["revision"], b["chromium_revision"], item["name"] + " revision")
            same(item["browserVersion"], b["chromium_version"], item["name"] + " version")
        require(b["chromium_version"] in info["executable_version"].split(),
                "actual Chromium executable version drift: " + info["executable_version"])


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--profile", choices=("static", "review", "web", "browser", "offline"), default="static")
    p.add_argument("--base", help="exact pull request base SHA; CI checks lock immutability")
    p.add_argument("--assets", action="store_true")
    p.add_argument("--chromium", action="store_true")
    args = p.parse_args()
    try:
        lock = verify_static(ROOT)
        if args.base:
            verify_base(ROOT, lock, args.base)
        verify_live(ROOT, lock, args.profile, args.assets, args.chromium)
    except (Drift, OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as e:
        p.exit(1, f"PLATFORM ENVIRONMENT DRIFT: {e}\n")
    print("PLATFORM ENVIRONMENT PASS:", lock["environment_id"], args.profile,
          "assets=" + str(args.assets), "chromium=" + str(args.chromium))
    print("Environment identity only; Runner v2/G6 acceptance is not asserted.")


if __name__ == "__main__":
    main()
