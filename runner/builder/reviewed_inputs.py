#!/usr/bin/env python3
"""Reviewed source admission and candidate construction, shared by builds/tests.

Only the common Module Builder constructs artifacts. This module binds the
reviewed input records; it neither registers an experiment nor executes it.
"""
import argparse
import importlib.util
import json
from pathlib import Path
import sys
import tempfile

import module_bundle as bundle

ROOT = Path(__file__).resolve().parents[2]
G2_MAIN = "8e884177deadbfc4fc0ff318f198b6e8a5bfe105"
G2_TREE = "3e2534fb07a0de18c5ff25869a173d70da80cfbd"
X_SYNC_SHA = "20b01085240e661bffc7f59383f21b90f112d669784220c6e59c801243216d22"


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, ROOT / path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


errgroup = load("g2_errgroup", "scripts/verify-g2-errgroup-input.py")
source_auditor = load("g2_source_auditor", "scripts/audit-g2-source-inventory.py")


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


def identity(name, source, evidence, editable=(), revision="candidate-20261209"):
    return dict(experiment=name, revision=revision, source=source,
                origin_evidence_sha256=bundle.sha(evidence), editable_files=list(editable),
                timeout_ms=120000)


def admit_stage01(checkout):
    """Admit only the clean, frozen Stage 01 source recorded in G2."""
    raw = (ROOT / "docs/audits/g2-inventory-20261209/stage01.json").read_bytes()
    fixed = json.loads(raw)
    tag, commit, tree, _ = source_auditor.SOURCES["stage01"]
    bundle.require((fixed["repository"], fixed["tag"], fixed["commit"], fixed["tree"]) ==
                   ("bruceblink/go-sqldb", tag, commit, tree), "database source identity drift")
    bundle.require(fixed["module"] == source_auditor.MODULE and not fixed["external_modules"],
                   "database dependency identity drift")
    root = Path(checkout).resolve(strict=True)
    before = source_auditor.inventory(root, commit, tree)
    expected = {r["path"]: {k: r[k] for k in ("path", "mode", "git_blob", "bytes", "sha256")}
                for r in fixed["files"]}
    bundle.require(len(expected) == len(fixed["files"]) and before == expected,
                   "database source inventory drift")
    data, rows = {}, []
    for r in fixed["files"]:
        name = r["path"]
        value = (root / name).read_bytes()
        bundle.require((len(value), bundle.sha(value)) == (r["bytes"], r["sha256"]),
                       "database source bytes drift: " + name)
        data[name] = value
        row = {k: r[k] for k in ("path", "bytes", "sha256")}
        if r["role"] in ("go-source", "internal-test", "external-test", "module-metadata"):
            row["role"] = "source"
        else:
            row.update(role="excluded", reason=r["role"])
        rows.append(row)
    bundle.require(before == source_auditor.inventory(root, commit, tree),
                   "database checkout changed during admission")
    inventory = dict(module_path=fixed["module"], language=fixed["language"],
                     mod_mode="readonly", files=rows)
    ident = identity("go-sqldb-stage01",
                     dict(repository=fixed["repository"], stage_tag=tag, commit=commit, tree=tree), raw)
    return data, inventory, ident, raw


def build_stage01(checkout, target, destination, node="node"):
    root = Path(checkout).resolve(strict=True)
    destination = Path(destination).absolute()
    destination = destination.parent.resolve(strict=True) / destination.name
    bundle.require(destination != root and root not in destination.parents
                   and destination != ROOT and ROOT not in destination.parents,
                   "private candidate must remain outside both repositories")
    bundle.require(not destination.exists() and not destination.is_symlink(), "output exists")
    with tempfile.TemporaryDirectory(prefix=".forgelab-stage01-", dir=destination.parent) as td:
        data, inventory, ident, raw = admit_stage01(root)
        source = Path(td) / "input"
        materialize(source, data)
        staged = Path(td) / "candidate"
        result = bundle.build_candidate(source, inventory, ident, raw, target, {}, staged, node=node)
        reviewed = read_record("g3-module-bundle-20261209.json")["bundles"]["stage01"]
        expected = {k: v for k, v in reviewed.items() if k != "host_reference"}
        bundle.require(result == expected, "Stage 01 candidate differs from reviewed G3 identity")
        bundle.require(not destination.exists() and not destination.is_symlink(), "output changed")
        staged.rename(destination)
        return result


def build_corpus(target, dependency, destination, node, stage01_checkout=None):
    destination = destination.absolute()
    destination = destination.parent.resolve(strict=True) / destination.name
    bundle.require(ROOT != destination and ROOT not in destination.parents,
                   "private candidate corpus must remain outside repository")
    bundle.require(not destination.exists() and not destination.is_symlink(), "output exists")
    if stage01_checkout is not None:
        stage01_checkout = Path(stage01_checkout).resolve(strict=True)
        bundle.require(destination != stage01_checkout and stage01_checkout not in destination.parents,
                       "private corpus must remain outside database checkout")
    target = target.resolve(strict=True)
    dependency = dependency.resolve(strict=True)
    result = {"status": "G4_INTEGRATION_CORPUS_VERIFIED"}
    with tempfile.TemporaryDirectory(prefix=".forgelab-reviewed-", dir=destination.parent) as td:
        tmp = Path(td)
        staged = tmp / "corpus"
        staged.mkdir()
        real_raw = (ROOT / "docs/audits/g2-real-module-20261209.json").read_bytes()
        real_identity = identity("g3-real-module-reference",
            dict(repository="bruceblink/forgelab", stage_tag="", commit=G2_MAIN, tree=G2_TREE),
            real_raw)
        result["real-module"] = bundle.build_candidate(
            ROOT / "runner/contract/fixtures/real-go-module", describe_real(), real_identity,
            real_raw, target, {}, staged / "real-module", node=node)
        err_raw = (ROOT / "docs/audits/g2-errgroup-input-20261209.json").read_bytes()
        inputs, solution = errgroup.derive(errgroup.origin(ROOT))
        source = tmp / "errgroup"
        materialize(source, inputs)
        err_identity = identity("go-errgroup-cancellation",
            dict(repository="bruceblink/forgelab", stage_tag="",
                 commit=errgroup.ORIGIN_COMMIT,
                 tree="e4ecb701ac504098db4baefb304f2ca0a37871b9"),
            err_raw, ["src/taskgroup/run.go"], revision="v2")
        deps = {("golang.org/x/sync", "v0.7.0"): dict(path=dependency, sha256=X_SYNC_SHA)}
        result["errgroup-v2"] = bundle.build_candidate(source, describe_errgroup(), err_identity,
            err_raw, target, deps, staged / "errgroup-v2", node=node)
        expected = json.loads(err_raw)["reference_edit"]
        bundle.require(len(solution) == expected["bytes"] and bundle.sha(solution) == expected["sha256"],
                       "fixed reference edit drift")
        (staged / "solution-edit.go.txt").write_bytes(solution)
        if stage01_checkout is not None:
            result["stage01"] = build_stage01(stage01_checkout, target, staged / "stage01", node)
        bundle.require(not destination.exists() and not destination.is_symlink(), "output changed")
        staged.rename(destination)
    return result


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("target_go", type=Path)
    p.add_argument("x_sync_zip", type=Path)
    p.add_argument("output", type=Path)
    p.add_argument("--node", default="node")
    p.add_argument("--stage01-checkout", type=Path,
                   help="include a private candidate from the frozen Stage 01 checkout")
    a = p.parse_args()
    print(json.dumps(build_corpus(a.target_go, a.x_sync_zip, a.output, a.node, a.stage01_checkout),
                     sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
