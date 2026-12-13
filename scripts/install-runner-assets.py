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
import zipfile

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "web/public"
CATALOG = ROOT / "web/src/runtime/catalog.generated.mjs"
SDK_RECORD = ROOT / "docs/audits/source-provenance-unkernel-v0.3.0-261129-61519ce-20261201.json"
SQLDB_LICENSE = ROOT / "docs/audits/g5-stage01-go-sqldb-license.txt"
SQLDB_RECORD = ROOT / "docs/audits/g5-stage01-admission-20261212.json"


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


def extract_notices(target_go, dependency, dest):
    # Inputs have independently fixed distribution identities. Copy only
    # the selected upstream notices; never unpack arbitrary archive paths.
    go = file_bytes(target_go, 67129258)
    require(len(go) == 67129258 and sha(go) == "3392582988a273a87ab5043ee1b2c9c17a2c3c00580bf9326c47a2e0aaaeac92", "Go archive drift")
    dep = file_bytes(dependency, 26990)
    require(len(dep) == 26990 and sha(dep) == "20b01085240e661bffc7f59383f21b90f112d669784220c6e59c801243216d22", "x/sync archive drift")
    dest.mkdir()
    with tarfile.open(fileobj=io.BytesIO(go), mode="r:gz") as archive:
        for name in ("LICENSE", "PATENTS"):
            members = [m for m in archive.getmembers() if m.name == "go/" + name]
            require(len(members) == 1 and members[0].isfile() and 0 < members[0].size <= 65536, "Go notice drift")
            raw = archive.extractfile(members[0]).read()
            require(len(raw) == members[0].size, "Go notice length")
            (dest / ("GO-" + name)).write_bytes(raw)
    with zipfile.ZipFile(io.BytesIO(dep)) as archive:
        for name in ("LICENSE", "PATENTS"):
            members = [m for m in archive.infolist() if m.filename == "golang.org/x/sync@v0.7.0/" + name]
            require(len(members) == 1 and 0 < members[0].file_size <= 65536, "x/sync notice drift")
            (dest / ("SYNC-" + name)).write_bytes(archive.read(members[0]))
    record = json.loads(SQLDB_RECORD.read_bytes())["license"]
    license_bytes = file_bytes(SQLDB_LICENSE, 65536)
    require(record["repository"] == "bruceblink/go-sqldb" and record["path"] == "LICENSE"
            and record["commit"] == "513ba4eabf2f3bbb0b99dc6cb06b5091a1da0afe"
            and record["parent_commit"] == "7196d7fdfe513368f12ff87266100bc4945d2f73"
            and record["git_blob"] == "b18b11fb480d93b5a81f5c9c525ac231798ef213"
            and record["bytes"] == len(license_bytes) == 1067
            and record["sha256"] == sha(license_bytes) == "50439e24a761ce1d304c627bb9f17a1658b07f0f156ba3f8aeca67811fc933c7",
            "go-sqldb MIT license source identity drift")
    git_blob = hashlib.sha1(b"blob " + str(len(license_bytes)).encode("ascii") + b"\0" + license_bytes).hexdigest()
    require(git_blob == record["git_blob"], "go-sqldb MIT license Git blob drift")
    (dest / "SQLDB-LICENSE").write_bytes(license_bytes)


def main():
    require(len(sys.argv) == 5 or
            (len(sys.argv) == 6 and sys.argv[5] == "--dependency-archives"),
            "usage: install-runner-assets.py STAGE SDK GO_TAR DEPENDENCY [--dependency-archives]")
    stage, sdk, target_go = [Path(p).resolve(strict=True) for p in sys.argv[1:4]]
    dependency = Path(sys.argv[4])
    if len(sys.argv) == 6:
        sys.path.insert(0, str(ROOT / "runner/builder"))
        from dependency_acquisition import LEGACY_SYNC, verified_archive_set
        from reviewed_inputs import reviewed_sources
        archives = verified_archive_set(list(reviewed_sources().values()), dependency)
        # The existing notice format remains intentionally closed until the
        # notice declaration and static verification increment is accepted.
        require(set(archives) == {LEGACY_SYNC}, "unsupported dependency notice set")
        dependency = archives[LEGACY_SYNC]
    else:
        dependency = dependency.resolve(strict=True)
    require(file_bytes(stage / "catalog.generated.mjs", 262144) == file_bytes(CATALOG, 262144),
            "generated Registry differs from reviewed compiled catalog")
    verify_sdk(sdk)
    # Stage all replacements before modifying generated public paths.
    targets = ["runner-v2", "vendor/unkernel", "runner-notices", "runtime-assets", "go-lab"]
    for name in targets:
        tracked = subprocess.check_output(["git", "ls-files", "--", "web/public/" + name], cwd=ROOT)
        require(not tracked, "refuse to replace tracked assets: " + name)
        path = PUBLIC / name
        require(not path.is_symlink() and (not path.exists() or path.is_dir()), "unexpected generated asset path")
    require(not (PUBLIC / "vendor").is_symlink(), "vendor symlink")
    tmp = Path(tempfile.mkdtemp(prefix=".runner-assets-", dir=ROOT / "web"))
    preserve = False
    try:
        shutil.copytree(stage / "public/runner-v2", tmp / "runner-v2")
        shutil.copytree(sdk, tmp / "vendor/unkernel")
        extract_notices(target_go, dependency, tmp / "runner-notices")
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
            for name in targets[:3]:
                path = PUBLIC / name
                path.parent.mkdir(parents=True, exist_ok=True)
                (tmp / name).rename(path)
                installed.append(name)
        except BaseException:
            preserve = True
            for name in reversed(installed):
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
