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
import git_source_proof as git_proof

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
        if entry["materialization"]["kind"] != "database-checkout":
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
    git_proof.verify_inventory(git_proof.prove_subtree(root, commit, tree, ""), fixed["files"])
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


def reviewed_dependency_inputs(declarations, archives):
    """Select exact caller-supplied archives; the common Builder still verifies ZIP/go.sum/vendor."""
    required = {}
    for declaration in declarations:
        for dep in declaration["dependencies"]:
            key = (dep["module_path"], dep["version"])
            bundle.require(key not in required or required[key] == dep["sha256"],
                           "conflicting reviewed dependency identity")
            required[key] = dep["sha256"]
    bundle.require(set(archives) == set(required), "missing/extra declared dependency archive")
    verified = {}
    for key, digest in required.items():
        path = Path(archives[key])
        raw = bundle.graph.read_file(path)
        bundle.require(bundle.sha(raw) == digest, "declared dependency archive digest mismatch")
        verified[key] = dict(path=path.absolute(), sha256=digest)
    return verified


def candidate_dependencies(declaration, verified):
    selected = {}
    for dep in declaration["dependencies"]:
        key = (dep["module_path"], dep["version"])
        bundle.require(key in verified and verified[key]["sha256"] == dep["sha256"],
                       "declared dependency identity mismatch")
        selected[key] = verified[key]
    return selected


def prepare_repo_module(declaration, raw, record):
    """Read a complete, reviewed local module without dispatching on experiment ID."""
    root_name = declaration["materialization"]["module_root"]
    bundle.graph.path_ok(root_name)
    bundle.require(root_name.startswith(("experiments/", "runner/contract/fixtures/")),
                   "unsupported local module root")
    root = ROOT
    for component in root_name.split("/"):
        root = root / component
        bundle.require(stat.S_ISDIR(root.lstat().st_mode), "invalid local module directory")
    if record.get("format") == "forgelab-g2-real-module-v1":
        # The historical record lacks an embedded source/root identity. Keep
        # its exact reviewed exception rather than weakening new admission.
        bundle.require(bundle.sha(raw) == "830084af93e2d611d5e7d8ceb3edad99e64fa4cea9434063ea69470fc9e48402"
                       and declaration["source"] ==
                       dict(repository="bruceblink/forgelab", stage_tag="", commit=G2_MAIN, tree=G2_TREE)
                       and root_name == "runner/contract/fixtures/real-go-module"
                       and declaration["editable_files"] == record["editable_files"] == [],
                       "fixed real module source identity drift")
        inventory = describe_real(record)
    else:
        bundle.require(set(record) == {"format", "source", "module_root", "inventory"}
                       and record["format"] == "forgelab-reviewed-local-module-v1"
                       and record["source"] == declaration["source"]
                       and record["module_root"] == root_name
                       and declaration["source"]["repository"] == "bruceblink/forgelab"
                       and not declaration["source"]["stage_tag"]
                       and not declaration["editable_files"],
                       "local module source identity mismatch")
        inventory = record["inventory"]
    git_proof.acquire_local_proof(ROOT, declaration["source"], root_name, inventory["files"])
    _, data = bundle.graph.read_inventory(root, inventory)
    return inventory, data


def build_local_candidate(declaration, verified_dependencies, target, temporary, destination, node):
    raw, record = read_source_inventory(declaration)
    kind = declaration["materialization"]["kind"]
    solution = None
    if kind == "repo-module":
        inventory, data = prepare_repo_module(declaration, raw, record)
    elif kind == "historical-errgroup":
        bundle.require(declaration["source"] == dict(repository="bruceblink/forgelab", stage_tag="",
                       commit=errgroup.ORIGIN_COMMIT, tree="e4ecb701ac504098db4baefb304f2ca0a37871b9")
                       and declaration["materialization"]["origin_root"] == errgroup.SUBTREE
                       and record["source_repository"] == declaration["source"]["repository"]
                       and record["origin_commit"] == declaration["source"]["commit"]
                       and declaration["editable_files"] == record["editable_files"],
                       "fixed errgroup source identity drift")
        proof = git_proof.acquire_local_proof(ROOT, declaration["source"],
                                             errgroup.SUBTREE, record["origin_files"])
        bundle.require(proof["subtree"] == record["origin_subtree"], "fixed errgroup Git subtree drift")
        entries = errgroup.origin(ROOT)
        git_proof.verify_inventory(proof, [
            dict(path=path, git_blob=row["blob"], bytes=len(row["data"]),
                 sha256=bundle.sha(row["data"])) for path, row in entries.items()])
        data, solution = errgroup.derive(entries)
        inventory = describe_errgroup(record)
    else:
        raise ValueError("unsupported local source materialization")
    source = temporary / ("input-" + declaration["id"])
    materialize(source, data)
    ident = identity(declaration["experiment"], declaration["source"], raw,
                     declaration["editable_files"], revision=declaration["revision"])
    result = bundle.build_candidate(source, inventory, ident, raw, target,
                                    candidate_dependencies(declaration, verified_dependencies),
                                    destination / declaration["id"], node=node)
    bundle.require(all(result[key] == value for key, value in declaration["expected"].items()),
                   "local candidate differs from reviewed declaration")
    if solution is not None:
        expected = declaration["referenceEdit"]
        bundle.require(expected == record["reference_edit"] and
                       len(solution) == expected["bytes"] and bundle.sha(solution) == expected["sha256"],
                       "fixed reference edit drift")
        (destination / declaration["reference_edit"]["file"]).write_bytes(solution)
    return result


def build_corpus(target, dependency, destination, node, stage01_checkout=None,
                 stage05_checkout=None, *, database_checkouts=None, dependency_archives=None):
    destination = destination.absolute()
    destination = destination.parent.resolve(strict=True) / destination.name
    bundle.require(ROOT != destination and ROOT not in destination.parents,
                   "private candidate corpus must remain outside repository")
    bundle.require(not destination.exists() and not destination.is_symlink(), "output exists")
    product = database_checkouts is not None
    if not product:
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
    declarations = reviewed_sources(node)
    local = [d for d in declarations.values()
             if d["materialization"]["kind"] != "database-checkout"]
    if not product:
        local = [declarations[name] for name in ("real-module", "errgroup-v2")]
    # Existing positional x/sync archive is a compatibility adapter for
    # historical replays and the current shell/notice installer. New product
    # acquisition is a separate increment; the Builder accepts a typed map.
    if dependency_archives is None:
        dependency_archives = {("golang.org/x/sync", "v0.7.0"): dependency} if dependency is not None else {}
    else:
        bundle.require(dependency is None, "cannot mix legacy and declared dependency archives")
    verified = reviewed_dependency_inputs(local + [declarations[k] for k in checkouts],
                                          dependency_archives)
    result = {"status": "G4_INTEGRATION_CORPUS_VERIFIED"}
    with tempfile.TemporaryDirectory(prefix=".forgelab-reviewed-", dir=destination.parent) as td:
        tmp = Path(td)
        staged = tmp / "corpus"
        staged.mkdir()
        for declaration in local:
            result[declaration["id"]] = build_local_candidate(
                declaration, verified, target, tmp, staged, node)
        for stage, checkout in checkouts.items():
            result[stage] = build_database_stage(stage, checkout, target, staged / stage, node)
        if product:
            bundle.require(set(result) == set(declarations) | {"status"},
                           "product candidate set differs from reviewed declarations")
        bundle.require(not destination.exists() and not destination.is_symlink(), "output changed")
        staged.rename(destination)
    return result


def build_product_corpus(target, dependency, destination, node, *, dependency_archives=None):
    with tempfile.TemporaryDirectory(prefix="forgelab-product-checkouts-") as td:
        checkouts = fetch_database_checkouts(Path(td), node)
        return build_corpus(target, dependency, destination, node,
                            database_checkouts=checkouts, dependency_archives=dependency_archives)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("target_go", type=Path)
    p.add_argument("x_sync_zip", type=Path, nargs="?", help="legacy fixed x/sync archive")
    p.add_argument("output", type=Path)
    p.add_argument("--node", default="node")
    p.add_argument("--dependency-archives", type=Path,
                   help="complete declaration-driven product archive directory")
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
        if a.dependency_archives is not None:
            if a.x_sync_zip is not None:
                p.error("cannot mix legacy and declared dependency archives")
            from dependency_acquisition import verified_archive_set
            archives = verified_archive_set(list(reviewed_sources(a.node).values()), a.dependency_archives)
            result = build_product_corpus(a.target_go, None, a.output, a.node,
                                          dependency_archives=archives)
        else:
            if a.x_sync_zip is None:
                p.error("product build requires dependency archives")
            result = build_product_corpus(a.target_go, a.x_sync_zip, a.output, a.node)
    else:
        if a.dependency_archives is not None or a.x_sync_zip is None:
            p.error("historical replay requires the legacy x/sync archive")
        result = build_corpus(a.target_go, a.x_sync_zip, a.output, a.node,
                              a.stage01_checkout, a.stage05_checkout)
    print(json.dumps(result, sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
