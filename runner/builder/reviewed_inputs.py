#!/usr/bin/env python3
"""Reviewed source admission and candidate construction, shared by builds/tests.

Only the common Module Builder constructs artifacts. This module binds the
reviewed input records; it neither registers an experiment nor executes it.
"""
import argparse
import importlib.util
import json
import os
import re
import stat
import subprocess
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


def describe_real(record=None):
    # Default retained for historical G3 reference replays.
    if record is None:
        record = read_record("g2-real-module-20261209.json")
    rows = [{**r, "path": r["path"].removeprefix("src/"),
             "role": "fixture" if "/testdata/" in r["path"] else "source"}
            for r in record["files"]]
    return dict(module_path=record["module_path"], language=record["language"],
                mod_mode="readonly", files=rows)


def describe_errgroup(record=None):
    # Default retained for historical G3 reference replays.
    if record is None:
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


def reviewed_sources(node="node"):
    """Resolve the same committed declarations used by the product stager."""
    script = ("import {loadReviewedExperiments} from './scripts/reviewed-experiments.mjs';"
              "console.log(JSON.stringify(await loadReviewedExperiments()));")
    entries = json.loads(subprocess.check_output(
        [node, "--input-type=module", "-e", script], cwd=ROOT, timeout=30))
    return {entry["id"]: entry for entry in entries}


def read_source_inventory(declaration):
    """Recheck raw evidence bytes at the Python Builder trust boundary."""
    reference = declaration["source_inventory"]
    bundle.require(set(reference) == {"record", "sha256"}, "invalid source inventory reference")
    name = reference["record"]
    bundle.require(isinstance(name, str) and len(name) <= 512 and
                   re.fullmatch(r"(?:[a-z0-9][a-z0-9-]{0,127}/){0,4}[a-z0-9][a-z0-9-]{0,127}\.json", name)
                   and isinstance(reference["sha256"], str) and
                   re.fullmatch(r"[0-9a-f]{64}", reference["sha256"]),
                   "invalid source inventory reference")
    directory = ROOT
    for part in ("docs", "audits", *name.split("/")[:-1]):
        directory = directory / part
        bundle.require(stat.S_ISDIR(directory.lstat().st_mode), "invalid source inventory directory")
    path = directory / name.split("/")[-1]
    info = path.lstat()
    bundle.require(stat.S_ISREG(info.st_mode) and 0 < info.st_size <= 4194304,
                   "invalid source inventory file")
    raw = path.read_bytes()
    bundle.require(len(raw) == info.st_size and bundle.sha(raw) == reference["sha256"],
                   "source inventory digest mismatch")
    record = json.loads(raw)
    bundle.require(isinstance(record, dict), "invalid source inventory")
    return raw, record


def reviewed_database_sources(node="node"):
    """Use the existing strict declaration resolver for product source selection."""
    result = {}
    for entry in reviewed_sources(node).values():
        source = entry["source"]
        if source["repository"] == "bruceblink/forgelab" and not source["stage_tag"]:
            continue
        stage = entry["id"]
        bundle.require(source["repository"] == "bruceblink/go-sqldb"
                       and re.fullmatch(r"stage[0-9]{2,}", stage)
                       and bool(source["stage_tag"])
                       and entry["experiment"] == "go-sqldb-" + stage
                       and not entry["editable_files"],
                       "unsupported reviewed database source")
        result[stage] = entry
    return result


def fetch_database_checkouts(directory, node="node"):
    """Acquire exact reviewed commits; local overrides remain read-only inputs."""
    sources = reviewed_database_sources(node)
    checkouts = {}
    for stage, entry in sources.items():
        override = os.environ.get("FORGELAB_G5_" + stage.upper() + "_CHECKOUT")
        if override:
            checkouts[stage] = Path(override).resolve(strict=True)
            continue
        root = directory / stage
        subprocess.run(["git", "init", "--quiet", str(root)], check=True, timeout=120)
        subprocess.run(["git", "-C", str(root), "fetch", "--quiet", "--no-tags", "--depth=1",
                        "https://github.com/bruceblink/go-sqldb.git",
                        entry["source"]["commit"]], check=True, timeout=120)
        subprocess.run(["git", "-C", str(root), "checkout", "--quiet", "--detach",
                        "FETCH_HEAD"], check=True, timeout=120)
        checkouts[stage] = root
    return checkouts


def admit_database_source(stage, checkout, node="node"):
    """Admit only explicitly reviewed, clean database snapshots recorded in G2."""
    sources = reviewed_database_sources(node)
    bundle.require(stage in sources, "unsupported reviewed database stage")
    declaration = sources[stage]
    raw, fixed = read_source_inventory(declaration)
    source = declaration["source"]
    tag, commit, tree = source["stage_tag"], source["commit"], source["tree"]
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
    ident = identity(declaration["experiment"], source, raw,
                     revision=declaration["revision"])
    return data, inventory, ident, raw


def admit_stage01(checkout):
    return admit_database_source("stage01", checkout)


def admit_stage05(checkout):
    return admit_database_source("stage05", checkout)


def build_database_stage(stage, checkout, target, destination, node="node"):
    sources = reviewed_database_sources(node)
    bundle.require(stage in sources, "unsupported reviewed database stage")
    declaration = sources[stage]
    root = Path(checkout).resolve(strict=True)
    destination = Path(destination).absolute()
    destination = destination.parent.resolve(strict=True) / destination.name
    bundle.require(destination != root and root not in destination.parents
                   and destination != ROOT and ROOT not in destination.parents,
                   "private candidate must remain outside both repositories")
    bundle.require(not destination.exists() and not destination.is_symlink(), "output exists")
    with tempfile.TemporaryDirectory(prefix=".forgelab-" + stage + "-", dir=destination.parent) as td:
        data, inventory, ident, raw = admit_database_source(stage, root, node)
        source = Path(td) / "input"
        materialize(source, data)
        staged = Path(td) / "candidate"
        result = bundle.build_candidate(source, inventory, ident, raw, target, {}, staged, node=node)
        # Historical G3 identities remain independently checked.
        historical = read_record("g3-module-bundle-20261209.json")["bundles"]
        if stage in historical:
            expected = {k: v for k, v in historical[stage].items() if k != "host_reference"}
            bundle.require(result == expected, stage + " candidate differs from reviewed G3 identity")
        ref = declaration["candidate"]
        expected = read_record(ref["record"])
        for key in ref["keys"]:
            expected = expected[key]
        bundle.require(result == expected, stage + " candidate differs from reviewed declaration")
        bundle.require(not destination.exists() and not destination.is_symlink(), "output changed")
        staged.rename(destination)
        return result


def build_stage01(checkout, target, destination, node="node"):
    return build_database_stage("stage01", checkout, target, destination, node)


def build_stage05(checkout, target, destination, node="node"):
    return build_database_stage("stage05", checkout, target, destination, node)


def build_corpus(target, dependency, destination, node, stage01_checkout=None,
                 stage05_checkout=None, *, database_checkouts=None):
    destination = destination.absolute()
    destination = destination.parent.resolve(strict=True) / destination.name
    bundle.require(ROOT != destination and ROOT not in destination.parents,
                   "private candidate corpus must remain outside repository")
    bundle.require(not destination.exists() and not destination.is_symlink(), "output exists")
    if database_checkouts is None:
        # Historical G5 private replay interface; not the product selector.
        bundle.require(stage05_checkout is None or stage01_checkout is not None,
                       "Stage 05 private corpus requires the Stage 01 checkout")
        database_checkouts = {"stage01": stage01_checkout, "stage05": stage05_checkout}
    else:
        bundle.require(stage01_checkout is None and stage05_checkout is None,
                       "cannot mix product and historical checkout options")
        bundle.require(set(database_checkouts) == set(reviewed_database_sources(node))
                       and all(value is not None for value in database_checkouts.values()),
                       "product database checkout set differs from reviewed declarations")
    checkouts = {}
    for stage, checkout in database_checkouts.items():
        if checkout is not None:
            root = Path(checkout).resolve(strict=True)
            bundle.require(destination != root and root not in destination.parents,
                           "private corpus must remain outside database checkout")
            checkouts[stage] = root
    target = target.resolve(strict=True)
    dependency = dependency.resolve(strict=True)
    result = {"status": "G4_INTEGRATION_CORPUS_VERIFIED"}
    with tempfile.TemporaryDirectory(prefix=".forgelab-reviewed-", dir=destination.parent) as td:
        tmp = Path(td)
        staged = tmp / "corpus"
        staged.mkdir()
        declarations = reviewed_sources(node)
        real = declarations["real-module"]
        real_raw, real_record = read_source_inventory(real)
        bundle.require(real["source"] ==
                       dict(repository="bruceblink/forgelab", stage_tag="", commit=G2_MAIN, tree=G2_TREE)
                       and real["editable_files"] == real_record["editable_files"] == [],
                       "fixed real module source identity drift")
        real_identity = identity(real["experiment"], real["source"], real_raw,
                                 real["editable_files"], revision=real["revision"])
        result["real-module"] = bundle.build_candidate(
            ROOT / "runner/contract/fixtures/real-go-module", describe_real(real_record), real_identity,
            real_raw, target, {}, staged / "real-module", node=node)
        err = declarations["errgroup-v2"]
        err_raw, err_record = read_source_inventory(err)
        bundle.require(err["source"] == dict(repository="bruceblink/forgelab", stage_tag="",
                       commit=errgroup.ORIGIN_COMMIT, tree="e4ecb701ac504098db4baefb304f2ca0a37871b9")
                       and err_record["source_repository"] == err["source"]["repository"]
                       and err_record["origin_commit"] == err["source"]["commit"]
                       and err["editable_files"] == err_record["editable_files"],
                       "fixed errgroup source identity drift")
        inputs, solution = errgroup.derive(errgroup.origin(ROOT))
        source = tmp / "errgroup"
        materialize(source, inputs)
        err_identity = identity(err["experiment"], err["source"], err_raw,
                                err["editable_files"], revision=err["revision"])
        deps = {("golang.org/x/sync", "v0.7.0"): dict(path=dependency, sha256=X_SYNC_SHA)}
        result["errgroup-v2"] = bundle.build_candidate(source, describe_errgroup(err_record), err_identity,
            err_raw, target, deps, staged / "errgroup-v2", node=node)
        expected = err["referenceEdit"]
        bundle.require(expected == err_record["reference_edit"] and
                       len(solution) == expected["bytes"] and bundle.sha(solution) == expected["sha256"],
                       "fixed reference edit drift")
        (staged / err["reference_edit"]["file"]).write_bytes(solution)
        for declaration in (real, err):
            actual = result[declaration["id"]]
            bundle.require(all(actual[key] == value for key, value in declaration["expected"].items()),
                           "local candidate differs from reviewed declaration")
        for stage, checkout in checkouts.items():
            result[stage] = build_database_stage(stage, checkout, target, staged / stage, node)
        bundle.require(not destination.exists() and not destination.is_symlink(), "output changed")
        staged.rename(destination)
    return result


def build_product_corpus(target, dependency, destination, node):
    with tempfile.TemporaryDirectory(prefix="forgelab-product-checkouts-") as td:
        checkouts = fetch_database_checkouts(Path(td), node)
        return build_corpus(target, dependency, destination, node,
                            database_checkouts=checkouts)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("target_go", type=Path)
    p.add_argument("x_sync_zip", type=Path)
    p.add_argument("output", type=Path)
    p.add_argument("--node", default="node")
    p.add_argument("--product", action="store_true",
                   help="acquire the complete reviewed product database source set")
    p.add_argument("--stage01-checkout", type=Path,
                   help="include a private candidate from the frozen Stage 01 checkout")
    p.add_argument("--stage05-checkout", type=Path,
                   help="include a private Stage 05 candidate (requires Stage 01 checkout)")
    a = p.parse_args()
    if a.product:
        if a.stage01_checkout is not None or a.stage05_checkout is not None:
            p.error("--product cannot be combined with historical checkout options")
        result = build_product_corpus(a.target_go, a.x_sync_zip, a.output, a.node)
    else:
        result = build_corpus(a.target_go, a.x_sync_zip, a.output, a.node,
                              a.stage01_checkout, a.stage05_checkout)
    print(json.dumps(result, sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
