#!/usr/bin/env python3
"""Private, declaration-driven dependency acquisition for the reviewed product build.

No dependency version resolution is performed. The common Module Builder still
verifies ZIP identity, go.sum and vendor bytes before constructing a candidate.
"""
import argparse
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import tempfile

import module_bundle as bundle
import reviewed_inputs as reviewed

PROXY = "https://proxy.golang.org"
LEGACY_SYNC = ("golang.org/x/sync", "v0.7.0")


def dependency_plan(declarations):
    """Return a deterministic union of exact module/version/digest inputs."""
    required = {}
    for entry in declarations:
        seen = set()
        for dep in entry["dependencies"]:
            bundle.require(set(dep) == {"module_path", "version", "sha256"},
                           "invalid dependency descriptor")
            module, version, digest = (dep[k] for k in ("module_path", "version", "sha256"))
            bundle.require(isinstance(module, str) and len(module) <= 512
                           and all(re.fullmatch(r"[a-z0-9][a-z0-9._-]*", part)
                                   and not part.endswith(".") for part in module.split("/"))
                           and isinstance(version, str) and len(version) <= 128
                           and re.fullmatch(r"v[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?", version)
                           and isinstance(digest, str) and re.fullmatch(r"[a-f0-9]{64}", digest),
                           "invalid reviewed dependency identity")
            key = (module, version)
            bundle.require(key not in seen, "duplicate dependency declaration")
            seen.add(key)
            bundle.require(key not in required or required[key] == digest,
                           "conflicting reviewed dependency identity")
            required[key] = digest
    return [{"module_path": module, "version": version, "sha256": digest,
             "filename": bundle.sha((module + "@" + version).encode("ascii")) + ".zip",
             "url": PROXY + "/" + module + "/@v/" + version + ".zip"}
            for (module, version), digest in sorted(required.items())]


def _archive_bytes(path, digest):
    path = Path(path)
    st = path.lstat()
    bundle.require(stat.S_ISREG(st.st_mode) and 0 < st.st_size <= bundle.graph.MAX_FILE,
                   "invalid dependency archive: " + path.name)
    data = path.read_bytes()
    bundle.require(len(data) == st.st_size and bundle.sha(data) == digest,
                   "declared dependency archive digest mismatch")
    return data


def _download(url, destination):
    subprocess.run(["curl", "--disable", "--fail", "--silent", "--show-error", "--location",
                    "--retry", "3", "--proto", "=https", "--proto-redir", "=https",
                    "--connect-timeout", "15", "--max-time", "120",
                    "--max-filesize", str(bundle.graph.MAX_FILE), "--output", str(destination),
                    "--", url], check=True, timeout=600)


def acquire(declarations, destination, *, local_dir=None, legacy_sync=None, download=_download):
    """Acquire an atomic private archive set; local overrides never change bytes.

    The optional local directory must contain the entire exact set. The legacy
    x/sync override is accepted only for its declared identity, not a generic URL.
    """
    declarations = list(declarations)
    plan = dependency_plan(declarations)
    dest = Path(destination).absolute()
    dest = dest.parent.resolve(strict=True) / dest.name
    bundle.require(dest != reviewed.ROOT and reviewed.ROOT not in dest.parents,
                   "dependency output must be outside repository")
    bundle.require(not dest.exists() and not dest.is_symlink(), "dependency output exists")
    bundle.require(local_dir is None or legacy_sync is None, "mixed dependency overrides")
    if local_dir is not None:
        local_dir = Path(local_dir).absolute()
        bundle.require(stat.S_ISDIR(local_dir.lstat().st_mode), "invalid dependency input directory")
        local_dir = local_dir.resolve(strict=True)
        bundle.require(dest != local_dir and local_dir not in dest.parents,
                       "dependency output must remain outside override directory")
        bundle.require({p.name for p in local_dir.iterdir()} == {p["filename"] for p in plan},
                       "missing/extra dependency override archive")
    if legacy_sync is not None:
        bundle.require(any((p["module_path"], p["version"]) == LEGACY_SYNC for p in plan),
                       "undeclared legacy dependency override")

    with tempfile.TemporaryDirectory(prefix=".forgelab-dependencies-", dir=dest.parent) as td:
        stage = Path(td) / "archives"
        stage.mkdir(mode=0o700)
        archives = {}
        for dep in plan:
            key = (dep["module_path"], dep["version"])
            path = stage / dep["filename"]
            if local_dir is not None:
                path.write_bytes(_archive_bytes(local_dir / dep["filename"], dep["sha256"]))
            elif legacy_sync is not None and key == LEGACY_SYNC:
                path.write_bytes(_archive_bytes(legacy_sync, dep["sha256"]))
            else:
                download(dep["url"], path)
                _archive_bytes(path, dep["sha256"])
            archives[key] = path
        reviewed.reviewed_dependency_inputs(declarations, archives)
        bundle.require(not dest.exists() and not dest.is_symlink(), "dependency output changed")
        stage.rename(dest)
    return {key: dest / path.name for key, path in archives.items()}


def verified_archive_set(declarations, directory):
    """Reopen a complete acquired set at the consumer's trust boundary."""
    declarations = list(declarations)
    plan = dependency_plan(declarations)
    directory = Path(directory)
    bundle.require(stat.S_ISDIR(directory.lstat().st_mode), "invalid dependency archive directory")
    bundle.require({p.name for p in directory.iterdir()} == {p["filename"] for p in plan},
                   "missing/extra declared dependency archive")
    archives = {(p["module_path"], p["version"]): directory / p["filename"] for p in plan}
    reviewed.reviewed_dependency_inputs(declarations, archives)
    return archives


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("output", type=Path)
    p.add_argument("--node", default="node")
    a = p.parse_args()
    declarations = list(reviewed.reviewed_sources(a.node).values())
    archives = acquire(declarations, a.output,
                       local_dir=os.environ.get("FORGELAB_DEPENDENCY_ARCHIVES") or None,
                       legacy_sync=os.environ.get("FORGELAB_X_SYNC_ARCHIVE") or None)
    print(json.dumps({"archives": [{"module_path": k[0], "version": k[1],
                                  "sha256": bundle.sha(path.read_bytes()), "bytes": path.stat().st_size}
                                 for k, path in sorted(archives.items())]},
                     sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
