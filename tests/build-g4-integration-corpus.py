#!/usr/bin/env python3
"""Build the fixed G4 integration corpus with the sole Module Builder.

Test-only: outputs remain outside the repository and product static assets.
No registry publication, Guest execution, or experiment-specific compiler.
"""
import argparse
import importlib.util
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def load_reference():
    path = ROOT / "tests/g3-module-bundle.test.py"
    spec = importlib.util.spec_from_file_location("g3_bundle_reference", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("target_go", type=Path)
    p.add_argument("x_sync_zip", type=Path)
    p.add_argument("output", type=Path)
    p.add_argument("--node", default="node")
    a = p.parse_args()
    t = load_reference()
    b = t.bundle
    destination = a.output.absolute()
    destination = destination.parent.resolve(strict=True) / destination.name
    b.require(ROOT != destination and ROOT not in destination.parents,
              "private integration corpus must remain outside repository")
    b.require(not destination.exists() and not destination.is_symlink(), "output exists")
    target = a.target_go.resolve(strict=True)
    dependency = a.x_sync_zip.resolve(strict=True)
    with tempfile.TemporaryDirectory(prefix=".g4-integration-", dir=destination.parent) as td:
        tmp = Path(td)
        staged = tmp / "corpus"
        staged.mkdir()
        source = ROOT / "runner/contract/fixtures/real-go-module"
        real_raw = (ROOT / "docs/audits/g2-real-module-20261209.json").read_bytes()
        real_identity = t.make_identity("g3-real-module-reference",
            dict(repository="bruceblink/forgelab", stage_tag="", commit=t.G2_MAIN, tree=t.G2_TREE),
            real_raw)
        real = b.build_candidate(source, t.refs.describe_real(), real_identity, real_raw,
                                 target, {}, staged / "real-module", node=a.node)
        err_raw = (ROOT / "docs/audits/g2-errgroup-input-20261209.json").read_bytes()
        inputs, solution = t.refs.errgroup.derive(t.refs.errgroup.origin(ROOT))
        source = tmp / "errgroup"
        t.refs.materialize(source, inputs)
        identity = t.make_identity("go-errgroup-cancellation",
            dict(repository="bruceblink/forgelab", stage_tag="",
                 commit="4ebf1c065a986751ecbefa97037c34cd150b8613",
                 tree="e4ecb701ac504098db4baefb304f2ca0a37871b9"),
            err_raw, ["src/taskgroup/run.go"])
        identity["revision"] = "v2"
        deps = {("golang.org/x/sync", "v0.7.0"): dict(path=dependency, sha256=t.X_SYNC_SHA)}
        err = b.build_candidate(source, t.refs.describe_errgroup(), identity, err_raw,
                                target, deps, staged / "errgroup-v2", node=a.node)
        expected = json.loads(err_raw)["reference_edit"]
        b.require(len(solution) == expected["bytes"] and b.sha(solution) == expected["sha256"],
                  "fixed reference edit drift")
        (staged / "solution-edit.go.txt").write_bytes(solution)
        b.require(not destination.exists() and not destination.is_symlink(), "output destination changed")
        staged.rename(destination)
    print(json.dumps({"status":"G4_INTEGRATION_CORPUS_VERIFIED",
                      "errgroup-v2":err,"real-module":real}, sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
