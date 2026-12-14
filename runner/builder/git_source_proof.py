#!/usr/bin/env python3
"""Verify reviewed Git object identities without checkout, ref resolution, or execution.

This establishes content identity for a trusted repository's exact Git objects,
not a signature, author authentication, or a remote ownership claim.
"""
import hashlib
import os
from pathlib import Path
import re
import subprocess
import tempfile

import module_graph as graph

OID = re.compile(r"[0-9a-f]{40}")
MAX_TREE = 4 * 1024**2
MAX_FILES = 4096
MAX_TREES = 4096
MAX_DEPTH = 64
MAX_METADATA = 32 * 1024**2
MODES = {b"40000", b"100644", b"100755", b"120000", b"160000"}


def object_id(kind, raw):
    return hashlib.sha1(kind.encode("ascii") + b" " +
                        str(len(raw)).encode("ascii") + b"\0" + raw).hexdigest()


class GitObjects:
    def __init__(self, repository):
        self.repository = Path(repository).resolve(strict=True)
        # No replace refs, lazy network fetch or caller-supplied repository
        # redirection. Local Git object storage itself is a trusted build input.
        self.env = {k: v for k, v in os.environ.items()
                    if not k.startswith("GIT_")}
        self.env.update(GIT_NO_REPLACE_OBJECTS="1", GIT_NO_LAZY_FETCH="1",
                        GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull,
                        GIT_TERMINAL_PROMPT="0")
        graph.require(self.run("rev-parse", "--show-object-format").strip() == b"sha1",
                      "unsupported Git object format")
        self.metadata = 0

    def run(self, *args):
        return subprocess.check_output(["git", "--no-replace-objects", "-C",
                                        str(self.repository), *args],
                                       env=self.env, stderr=subprocess.PIPE, timeout=30)

    def has_commit(self, oid):
        # Batch-check distinguishes an absent object from a corrupt/ambiguous
        # object or a repository failure; only absence may trigger acquisition.
        result = subprocess.run(["git", "--no-replace-objects", "-C",
                                 str(self.repository), "cat-file",
                                 "--batch-check=%(objectname) %(objecttype)"],
                                input=(oid + "\n").encode("ascii"), env=self.env,
                                capture_output=True, check=True, timeout=30)
        graph.require(not result.stderr, "Git object lookup failed")
        if result.stdout == (oid + " missing\n").encode("ascii"):
            return False
        graph.require(result.stdout == (oid + " commit\n").encode("ascii"),
                      "reviewed Git commit identity mismatch")
        return True

    def read(self, kind, oid, cap):
        graph.require(isinstance(oid, str) and OID.fullmatch(oid), "invalid Git object ID")
        try:
            graph.require(self.run("cat-file", "-t", oid).strip() == kind.encode("ascii"),
                          "Git object type mismatch")
            size = int(self.run("cat-file", "-s", oid).strip())
            graph.require(0 <= size <= cap, "Git object byte budget")
            raw = self.run("cat-file", kind, oid)
        except subprocess.CalledProcessError as exc:
            raise ValueError("missing reviewed Git object: " + oid) from exc
        graph.require(len(raw) == size and object_id(kind, raw) == oid,
                      "Git object digest mismatch")
        return raw

    def tree(self, oid):
        raw = self.read("tree", oid, MAX_TREE)
        self.metadata += len(raw)
        graph.require(self.metadata <= MAX_METADATA, "Git tree metadata budget")
        pos, entries = 0, {}
        while pos < len(raw):
            sep = raw.find(b" ", pos)
            end = raw.find(b"\0", sep + 1)
            graph.require(sep > pos and end > sep + 1 and end + 21 <= len(raw),
                          "invalid Git tree encoding")
            mode, name = raw[pos:sep], raw[sep + 1:end]
            graph.require(mode in MODES and b"/" not in name and
                          name not in (b".", b"..") and name not in entries,
                          "invalid Git tree entry")
            entries[name] = (mode, raw[end + 1:end + 21].hex())
            pos = end + 21
        return entries


def prove_subtree(repository, commit, tree, module_root):
    """Return exact regular blob records from a hash-verified commit/subtree."""
    graph.require(isinstance(tree, str) and OID.fullmatch(tree), "invalid Git root tree")
    graph.require(isinstance(module_root, str), "invalid Git subtree path")
    if module_root:
        graph.path_ok(module_root)
    objects = GitObjects(repository)
    raw = objects.read("commit", commit, MAX_TREE)
    first = raw.split(b"\n", 1)[0]
    graph.require(first == b"tree " + tree.encode("ascii"), "Git commit root tree mismatch")
    subtree = tree
    for component in module_root.split("/") if module_root else ():
        item = objects.tree(subtree).get(component.encode("ascii"))
        graph.require(item is not None and item[0] == b"40000", "missing regular Git subtree")
        subtree = item[1]

    rows, folded, total, trees = {}, set(), 0, 0

    def walk(oid, prefix="", depth=0):
        nonlocal total, trees
        trees += 1
        graph.require(trees <= MAX_TREES and depth <= MAX_DEPTH, "Git subtree depth/count budget")
        for name, (mode, child) in objects.tree(oid).items():
            path = graph.path_ok(prefix + name.decode("ascii"))
            graph.require(path.lower() not in folded, "Git subtree case collision")
            folded.add(path.lower())
            if mode == b"40000":
                walk(child, path + "/", depth + 1)
                continue
            graph.require(mode in (b"100644", b"100755"), "nonregular Git subtree entry: " + path)
            graph.require(len(rows) < MAX_FILES, "Git subtree file count budget")
            value = objects.read("blob", child, min(graph.MAX_FILE, graph.MAX_TOTAL - total))
            total += len(value)
            rows[path] = dict(path=path, mode=mode.decode("ascii"), git_blob=child,
                              bytes=len(value), sha256=graph.sha(value))

    walk(subtree)
    graph.require(bool(rows), "empty Git module subtree")
    return dict(commit=commit, tree=tree, subtree=subtree, module_root=module_root,
                files=[rows[p] for p in sorted(rows)])


def verify_inventory(proof, records):
    """Bind complete inventory to the independently verified Git blob set."""
    expected = graph.unique_map(records, "path")
    actual = graph.unique_map(proof["files"], "path")
    graph.require(set(expected) == set(actual), "reviewed Git file set differs")
    for name, row in expected.items():
        graph.path_ok(name)
        fixed = actual[name]
        graph.require(type(row["bytes"]) is int and
                      (row["bytes"], row["sha256"]) == (fixed["bytes"], fixed["sha256"])
                      and all(row[k] == fixed[k] for k in ("mode", "git_blob") if k in row),
                      "reviewed Git blob bytes differ: " + name)
    return proof


LOCAL_REPOSITORY = "bruceblink/forgelab"
LOCAL_REMOTE = "https://github.com/bruceblink/forgelab.git"


def acquire_local_proof(repository, source, module_root, records):
    """Use exact local objects; a shallow checkout may acquire a missing commit
    in a private bare repository. Never fetch a ref, checkout source, or mutate
    the caller's worktree. Invalid present objects are not retried remotely.
    """
    graph.require(source["repository"] == LOCAL_REPOSITORY and not source["stage_tag"],
                  "unsupported local Git source")
    commit, tree = source["commit"], source["tree"]
    graph.require(isinstance(commit, str) and OID.fullmatch(commit) and
                  isinstance(tree, str) and OID.fullmatch(tree), "invalid reviewed Git identity")
    graph.path_ok(module_root)
    objects = GitObjects(repository)
    if not objects.has_commit(commit):
        graph.require(objects.run("rev-parse", "--is-shallow-repository").strip() == b"true",
                      "missing reviewed Git object: " + commit)
        with tempfile.TemporaryDirectory(prefix="forgelab-origin-") as td:
            private = Path(td)
            subprocess.run(["git", "init", "--quiet", "--bare", "--object-format=sha1", str(private)],
                           env=objects.env, check=True, timeout=30)
            subprocess.run(["git", "-C", str(private), "-c", "protocol.allow=never",
                            "-c", "protocol.https.allow=always", "fetch", "--quiet",
                            "--no-tags", "--depth=1", LOCAL_REMOTE, commit],
                           env=objects.env, check=True, timeout=120)
            result = prove_subtree(private, commit, tree, module_root)
    else:
        result = prove_subtree(repository, commit, tree, module_root)
    return verify_inventory(result, records)
