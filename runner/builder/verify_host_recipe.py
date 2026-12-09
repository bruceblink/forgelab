#!/usr/bin/env python3
"""Reference compile/link replay with the frozen Go host tools.

This is a developer build check of a verified candidate, not an execution
backend. It never runs the generated target binaries or the Guest tools.
Only the two fixed Guest root prefixes are mapped to a private host directory.
"""
import argparse
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile

import module_graph as graph

ROOT = Path(__file__).resolve().parents[2]
require, sha = graph.require, graph.sha


def command(env, args):
    p = subprocess.run(args, env=env, capture_output=True, text=True, timeout=120)
    require(p.returncode == 0, "reference command failed: " + p.stderr[-1500:] + p.stdout[-1000:])
    return p.stdout


def replay(directory, *, node="node"):
    directory = Path(directory).resolve(strict=True)
    verified = json.loads(command(os.environ, [str(node), str(ROOT / "runner/builder/verify_bundle.mjs"),
                                               str(directory)]))
    raw_manifest = (directory / "manifest.json").read_bytes()
    require(sha(raw_manifest) == verified["manifest_sha256"], "reference Manifest drift")
    m = json.loads(raw_manifest)
    parts = []
    for c in m["artifact"]["chunks"]:
        raw = (directory / f"part-{c['index']:02d}.bin").read_bytes()
        require(len(raw) == c["bytes"] and sha(raw) == c["sha256"], "reference chunk drift")
        parts.append(raw)
    raw = b"".join(parts)
    require(sha(raw) == verified["artifact_sha256"] and len(raw) == m["artifact"]["bytes"],
            "reference artifact drift")
    env = {**os.environ, **graph.ENV}
    env.pop("GOROOT", None)
    require(command(env, ["go", "env", "GOVERSION"]).strip() == "go1.27.4"
            and json.loads(command(env, ["go", "env", "-json", *graph.TARGET])) == graph.TARGET,
            "reference toolchain mismatch")
    for tool in ("compile", "link"):
        require(command(env, ["go", "tool", tool, "-V=full"]).strip() == tool + " version go1.27.4",
                "reference tool identity mismatch: " + tool)
    records = graph.unique_map(m["files"], "path")
    units = graph.unique_map(m["compile_units"], "id")
    targets = []
    with tempfile.TemporaryDirectory(prefix="forgelab-g3-host-recipe-") as td:
        inp, out = Path(td) / "input", Path(td) / "out"
        inp.mkdir()
        out.mkdir()
        seen = set()
        # The G1 adapter verified the restricted USTAR bytes. Read only
        # declared regular files and independently check lengths/digests
        # before materialization; never use tar.extractall.
        with tarfile.open(fileobj=io.BytesIO(raw), mode="r:gz") as archive:
            for member in archive:
                require(member.isfile() and member.name in records and member.name not in seen,
                        "unexpected reference member")
                seen.add(member.name)
                row = records[member.name]
                data = archive.extractfile(member).read()
                require(len(data) == row["bytes"] and sha(data) == row["sha256"],
                        "reference file digest mismatch")
                if row["role"] in ("source", "fixture", "archive", "recipe"):
                    dst = inp / graph.path_ok(member.name)
                    dst.parent.mkdir(parents=True, exist_ok=True)
                    dst.write_bytes(data)
        require(seen == set(records), "reference member set mismatch")

        def config(path):
            rows = []
            for line in (inp / path).read_text().splitlines():
                require(line.startswith("packagefile ") and "=" in line, "invalid verified recipe line")
                ident, value = line.split("=", 1)
                if value.startswith("/tmp/forgelab/input/"):
                    mapped = inp / graph.path_ok(value.removeprefix("/tmp/forgelab/input/"))
                elif value.startswith("/tmp/forgelab/out/"):
                    mapped = out / graph.path_ok(value.removeprefix("/tmp/forgelab/out/"))
                else:
                    raise ValueError("unexpected verified recipe root")
                require(mapped.is_file(), "missing reference archive: " + ident)
                rows.append(ident + "=" + str(mapped) + "\n")
            dst = out / (graph.digest_text(path) + ".cfg")
            dst.write_bytes("".join(rows).encode())
            return str(dst)

        for uid in verified["order"]:
            u = units[uid]
            language = "go1.27" if u["kind"] == "testmain" else m["toolchain"]["language"]
            dest = out / (graph.digest_text(uid) + ".a")
            command(env, ["go", "tool", "compile", "-p", u["compiler_path"], "-lang=" + language,
                          "-complete", "-pack", "-importcfg", config(u["importcfg"]), "-o", str(dest),
                          *[str(inp / path) for path in u["files"]]])
            require(dest.is_file() and dest.stat().st_size > 0, "reference compiler output missing")
        for t in m["test_targets"]:
            dest = out / (graph.digest_text(t["package"]) + ".test")
            command(env, ["go", "tool", "link", "-importcfg", config(t["linkcfg"]),
                          "-buildmode=exe", "-X", "testing.testBinary=1", "-o", str(dest),
                          str(out / (graph.digest_text(t["main_unit"]) + ".a"))])
            data = dest.read_bytes()
            require(len(data) >= 20 and data[:6] == b"\x7fELF\x02\x01"
                    and int.from_bytes(data[18:20], "little") == 183,
                    "reference test binary is not AArch64 ELF")
            targets.append(dict(package=t["package"], bytes=len(data), sha256=sha(data), architecture="AArch64"))
    return dict(status="HOST_REFERENCE_COMPILE_LINK_PASS", manifest_sha256=verified["manifest_sha256"],
                compiled_units=len(units), linked_targets=targets, target_binary_execution="NOT_RUN",
                guest_acceptance="NOT_RUN")


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("candidate", type=Path)
    p.add_argument("--node", default="node")
    a = p.parse_args()
    try:
        print(json.dumps(replay(a.candidate, node=a.node), sort_keys=True))
    except (OSError, KeyError, TypeError, ValueError, tarfile.TarError, subprocess.TimeoutExpired) as exc:
        print("G3 HOST REFERENCE BLOCKED: " + str(exc), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
