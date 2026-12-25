#!/usr/bin/env python3
"""Rebuild two reviewed private G6 source revisions; never register or publish."""
import argparse
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "runner/builder"))
import git_source_proof as proof
import module_bundle as bundle
import reviewed_inputs as reviewed

MODULE_ROOT = "experiments/go-sample-summary"
SOURCE_IDENTITIES = {
    "v1": (
        "4e9e48503fd8a0c32fcad4bce00e29e8169819d2",
        "f937b979186f7432e55fc703af172756aff25996",
        "47bd17132dde854c93368a4e8ca4bda729bcd5b031e843971bf734762200db3a",
    ),
    "v2": (
        "0759bc7d02641dc25d7ca6137971ae07a966f2d3",
        "5c3a7e46b16ca5e3f4add44e95cad69fd639620a",
        "56d34b976ba44cba68891b82abf0b4c3478201761c02efaf62b5f16b1872b069",
    ),
}


def declaration(rev, expected):
    commit, tree, digest = SOURCE_IDENTITIES[rev]
    return dict(id=f"sample-summary-{rev}", experiment="go-sample-summary", revision=rev,
                source=dict(repository="bruceblink/forgelab", stage_tag="", commit=commit, tree=tree),
                source_inventory=dict(record=f"g6-sample-summary-source-{rev}-20261225.json",
                                      sha256=digest),
                materialization=dict(kind="repo-module", module_root=MODULE_ROOT),
                editable_files=[], dependencies=[], reference_edit=None,
                expected={k: expected[k] for k in ("manifest_sha256", "artifact_sha256",
                                                   "base_module_sha256")})


def fixed_blob_bytes(repo, declaration, inventory):
    source = declaration["source"]
    objects = proof.GitObjects(repo)
    result = proof.prove_subtree(repo, source["commit"], source["tree"], MODULE_ROOT)
    proof.verify_inventory(result, inventory["files"])
    return {row["path"]: objects.read("blob", row["git_blob"], row["bytes"])
            for row in result["files"]}


def source_repository(temporary, source):
    local = proof.GitObjects(ROOT)
    if local.has_commit(source["commit"]):
        return ROOT
    # Same fixed HTTPS identity as the reviewed repo-module acquisition gate.
    # A shallow CI checkout must not rewrite or deepen its own object store.
    destination = temporary / "objects-v1"
    subprocess.run(["git", "init", "--bare", "--quiet", str(destination)],
                   env=local.env, check=True, timeout=120)
    subprocess.run(["git", "-C", str(destination), "fetch", "--quiet", "--no-tags", "--depth=1",
                    proof.LOCAL_REMOTE, source["commit"]],
                   env=local.env, check=True, timeout=120)
    return destination


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("target_go", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--node", default="node")
    args = parser.parse_args()
    output = args.output.absolute()
    bundle.require(output.parent.resolve(strict=True) == output.parent and
                   ROOT not in output.parents and output != ROOT and not output.exists()
                   and not output.is_symlink(), "output must be a new private directory")
    target = args.target_go.resolve(strict=True)
    record = reviewed.read_record("g6-sample-summary-private-candidates-20261225.json")
    bundle.require(record["format"] == "forgelab-g6-private-source-pair-v1", "wrong evidence format")
    evidence = record["candidates"]
    with tempfile.TemporaryDirectory(prefix="forgelab-g6-pair-", dir=output.parent) as tmp:
        work = Path(tmp)
        staged = work / "candidates"
        staged.mkdir()
        declarations = {r: declaration(r, evidence[r]) for r in SOURCE_IDENTITIES}
        raw, v1 = reviewed.read_source_inventory(declarations["v1"])
        data = fixed_blob_bytes(source_repository(work, declarations["v1"]["source"]),
                                declarations["v1"], v1["inventory"])
        try:
            # A historical declaration cannot be satisfied by the current v2 worktree.
            reviewed.prepare_repo_module(declarations["v1"], raw, v1)
        except ValueError as exc:
            bundle.require("input bytes differ:" in str(exc), "unexpected cross-revision rejection")
        else:
            raise ValueError("v2 worktree accepted as v1 source")
        source = work / "input-v1"
        reviewed.materialize(source, data)
        ident = reviewed.identity("go-sample-summary", declarations["v1"]["source"], raw, revision="v1")
        old = bundle.build_candidate(source, v1["inventory"], ident, raw, target, {},
                                     staged / "sample-summary-v1", node=args.node)
        # Current source goes through the actual shared product local-module Builder
        # entry, but the declaration is private and never loaded into product-registry.
        new = reviewed.build_local_candidate(declarations["v2"], {}, target, work, staged, args.node)
        bundle.require(old == evidence["v1"] and new == evidence["v2"],
                       "private source-pair candidate identity drift")
        for key in ("manifest_sha256", "artifact_sha256", "base_module_sha256"):
            bundle.require(old[key] != new[key], "revision identity collision: " + key)
        bundle.require(not output.exists() and not output.is_symlink(), "output changed")
        staged.rename(output)
    print(json.dumps({"status": "G6_PRIVATE_SOURCE_PAIR_BYTES_VERIFIED",
                      "candidates": {"v1": old, "v2": new},
                      "cross_revision_source_rejected": True,
                      "registration": "NOT_RUN", "guest_acceptance": "NOT_RUN",
                      "publication": "NOT_AUTHORIZED"}, sort_keys=True))


if __name__ == "__main__":
    main()
