#!/usr/bin/env python3
"""Install only reviewed, generated reference assets. Never deploy."""
import hashlib
import io
import json
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "web/public"
CATALOG = ROOT / "web/src/runtime/catalog.generated.mjs"
SDK_RECORD = ROOT / "docs/audits/source-provenance-unkernel-v0.3.0-261129-61519ce-20261201.json"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def file_bytes(path, cap):
    st = path.lstat()
    require(stat.S_ISREG(st.st_mode) and st.st_size <= cap, "invalid regular file: " + str(path))
    raw = path.read_bytes()
    require(len(raw) == st.st_size, "changed file: " + str(path))
    return raw


def verify_sdk(root):
    rows = json.loads(SDK_RECORD.read_bytes())["unkernel"]["vendor_files"]
    actual = {}
    for path in root.rglob("*"):
        require(not path.is_symlink(), "SDK symlink")
        if path.is_dir():
            continue
        name = path.relative_to(root).as_posix()
        raw = file_bytes(path, 25 * 1024**2)
        actual[name] = {"bytes": len(raw), "sha256": sha(raw)}
    require(set(actual) == set(rows), "SDK file set drift")
    for name, row in rows.items():
        require(actual[name] == {k: row[k] for k in ("bytes", "sha256")}, "SDK digest drift: " + name)


def load_notice_plan(node="node"):
    # Use the same strict resolver as the independent static verifier.
    script = ("import {loadRunnerNotices} from './scripts/reviewed-runner-notices.mjs';"
              "console.log(JSON.stringify(await loadRunnerNotices()));")
    return json.loads(subprocess.check_output(
        [node, "--input-type=module", "-e", script], cwd=ROOT, timeout=30))


def extract_notices(target_go, archives, dest, plan):
    # Extract only declared regular members of verified immutable archives.
    # The plan comes from load_notice_plan, not from user or runtime input.
    sys.path.insert(0, str(ROOT / "runner/builder"))
    import module_bundle as bundle

    required = {(d["module_path"], d["version"]) for d in plan["dependencies"]}
    require(set(archives) == required, "missing/extra dependency notice archive")
    payloads = {}

    def retain(name, raw, expected):
        require(name not in payloads and 0 < len(raw) <= 65536 and sha(raw) == expected,
                "runner notice bytes mismatch: " + name)
        payloads[name] = raw

    go_plan = plan["go"]
    go = file_bytes(target_go, bundle.GO_BYTES)
    require(go_plan["bytes"] == len(go) == bundle.GO_BYTES and
            go_plan["sha256"] == sha(go) == bundle.GO_SHA, "Go archive drift")
    with tarfile.open(fileobj=io.BytesIO(go), mode="r:gz") as archive:
        members = archive.getmembers()
        for row in go_plan["notices"]:
            selected = [m for m in members if m.name == "go/" + row["member"]]
            require(len(selected) == 1 and selected[0].isfile() and
                    0 < selected[0].size <= 65536, "Go notice member drift")
            raw = archive.extractfile(selected[0]).read()
            require(len(raw) == selected[0].size, "Go notice length")
            retain(row["name"], raw, row["sha256"])

    for dep in plan["dependencies"]:
        key = (dep["module_path"], dep["version"])
        raw = file_bytes(archives[key], bundle.graph.MAX_FILE)
        require(len(raw) == dep["bytes"] and sha(raw) == dep["sha256"],
                "dependency notice archive drift")
        files, _, _ = bundle.module_zip(raw, *key)
        for row in dep["notices"]:
            require(row["member"] in files, "missing dependency notice member")
            retain(row["name"], files[row["member"]], row["sha256"])

    for item in plan["source_licenses"]:
        record = item["license"]
        raw = file_bytes(ROOT / "docs/audits" / item["file"], 65536)
        require(len(raw) == record["bytes"], "source license length mismatch")
        blob = hashlib.sha1(b"blob " + str(len(raw)).encode("ascii") + b"\0" + raw).hexdigest()
        require(blob == record["git_blob"], "source license Git blob drift")
        retain(record["notice_file"], raw, record["sha256"])

    require({k: sha(v) for k, v in payloads.items()} == plan["expected"],
            "reviewed runner notice set mismatch")
    # Only write a private staging directory after all checks pass.
    dest.mkdir()
    for name, raw in sorted(payloads.items()):
        (dest / name).write_bytes(raw)


def main():
    require(len(sys.argv) == 5 or
            (len(sys.argv) == 6 and sys.argv[5] == "--dependency-archives"),
            "usage: install-runner-assets.py STAGE SDK GO_TAR DEPENDENCY [--dependency-archives]")
    stage, sdk, target_go = [Path(p).resolve(strict=True) for p in sys.argv[1:4]]
    dependency = Path(sys.argv[4])
    sys.path.insert(0, str(ROOT / "runner/builder"))
    from dependency_acquisition import LEGACY_SYNC, verified_archive_set
    from reviewed_inputs import reviewed_sources
    plan = load_notice_plan()
    if len(sys.argv) == 6:
        archives = verified_archive_set(list(reviewed_sources().values()), dependency)
    else:
        # Legacy private reference invocation may still pass the fixed ZIP.
        archives = {LEGACY_SYNC: dependency}
    require(file_bytes(stage / "catalog.generated.mjs", 262144) == file_bytes(CATALOG, 262144),
            "generated Registry differs from reviewed compiled catalog")
    verify_sdk(sdk)
    # Stage all replacements before modifying generated public paths.
    generated = ["runner-v2", "vendor/unkernel", "runner-notices", "opensource.txt"]
    targets = generated + ["runtime-assets", "go-lab"]
    for name in targets:
        tracked = subprocess.check_output(["git", "ls-files", "--", "web/public/" + name], cwd=ROOT)
        require(not tracked, "refuse to replace tracked assets: " + name)
        path = PUBLIC / name
        expected_type = path.is_file() if name == "opensource.txt" else path.is_dir()
        require(not path.is_symlink() and (not path.exists() or expected_type),
                "unexpected generated asset path")
    require(not (PUBLIC / "vendor").is_symlink(), "vendor symlink")
    tmp = Path(tempfile.mkdtemp(prefix=".runner-assets-", dir=ROOT / "web"))
    preserve = False
    try:
        shutil.copytree(stage / "public/runner-v2", tmp / "runner-v2")
        shutil.copytree(sdk, tmp / "vendor/unkernel")
        extract_notices(target_go, archives, tmp / "runner-notices", plan)
        source_index = subprocess.check_output(
            ["node", "scripts/product-source-index.mjs"], cwd=ROOT, timeout=30)
        require(0 < len(source_index) <= 262144, "invalid generated source index")
        (tmp / "opensource.txt").write_bytes(source_index)
        # Only own ignored build outputs are replaced. No release can use a
        # partially installed generation: the build re-verifies every byte.
        backups = tmp / "previous"
        backups.mkdir()
        installed, moved = [], []
        try:
            for name in targets:
                path = PUBLIC / name
                if path.exists():
                    backup = backups / name
                    backup.parent.mkdir(parents=True, exist_ok=True)
                    path.rename(backup)
                    moved.append(name)
            for name in generated:
                path = PUBLIC / name
                path.parent.mkdir(parents=True, exist_ok=True)
                (tmp / name).rename(path)
                installed.append(name)
        except BaseException:
            preserve = True
            for name in reversed(installed):
                if name == "opensource.txt":
                    (PUBLIC / name).unlink()
                else:
                    shutil.rmtree(PUBLIC / name)
            for name in reversed(moved):
                (backups / name).rename(PUBLIC / name)
            preserve = False
            raise
    finally:
        # A failed rollback must never discard the remaining backup.
        if not preserve:
            shutil.rmtree(tmp)
        else:
            print("Asset rollback incomplete; preserved private backup:", tmp, file=sys.stderr)
    print("REFERENCE_ASSETS_INSTALLED_NOT_DEPLOYED")


if __name__ == "__main__":
    main()
