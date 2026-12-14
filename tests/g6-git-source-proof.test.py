#!/usr/bin/env python3
"""Independent Git object identities and reviewed source admission tests."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "runner/builder"))
import git_source_proof as proof
import module_graph as graph


class GitSourceProofTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="forgelab-git-proof-")
        self.addCleanup(self.temp.cleanup)
        self.repo = Path(self.temp.name)
        self.git("init", "-q")
        self.git("config", "user.name", "ForgeLab test")
        self.git("config", "user.email", "test@example.invalid")
        self.root = self.repo / "experiments/new-module"
        self.root.mkdir(parents=True)
        self.files = {"go.mod": b"module example.com/new\n\ngo 1.27\n",
                      "value.go": b"package newmodule\nconst Value = 1\n"}
        for p, raw in self.files.items():
            (self.root / p).write_bytes(raw)
        self.git("add", ".")
        self.git("commit", "-qm", "fixed source")
        self.commit = self.git("rev-parse", "HEAD").decode().strip()
        self.tree = self.git("rev-parse", "HEAD^{tree}").decode().strip()
        self.inventory = [{"path": p, "bytes": len(v), "sha256": graph.sha(v)}
                          for p, v in self.files.items()]

    def git(self, *args):
        return subprocess.check_output(["git", "-C", str(self.repo), *args])

    def read(self, commit=None, tree=None, path="experiments/new-module"):
        return proof.prove_subtree(self.repo, commit or self.commit, tree or self.tree, path)

    def test_actual_git_objects_and_inventory(self):
        result = self.read()
        self.assertEqual(proof.verify_inventory(result, self.inventory), result)
        self.assertEqual(result["commit"], self.commit)
        self.assertEqual(result["subtree"], self.git("rev-parse", self.commit + ":experiments/new-module").decode().strip())
        self.assertEqual(len(result["files"]), 2)

    def test_root_tree_and_source_admission(self):
        source = dict(repository="bruceblink/forgelab", stage_tag="", commit=self.commit, tree=self.tree)
        root = proof.prove_subtree(self.repo, self.commit, self.tree, "")
        self.assertEqual(root["subtree"], self.tree)
        self.assertEqual({r["path"] for r in root["files"]},
                         {"experiments/new-module/" + p for p in self.files})
        fixed = proof.acquire_local_proof(self.repo, source, "experiments/new-module", self.inventory)
        self.assertEqual(fixed, self.read())
        with self.assertRaisesRegex(ValueError, "missing reviewed Git object"):
            proof.acquire_local_proof(self.repo, {**source, "commit": "a" * 40},
                                      "experiments/new-module", self.inventory)

    def test_shallow_acquires_fixed_commit_in_private_store(self):
        (self.root / "value.go").write_bytes(b"package newmodule\nconst Value = 2\n")
        self.git("add", ".")
        self.git("commit", "-qm", "new HEAD")
        with tempfile.TemporaryDirectory(prefix="forgelab-shallow-") as td:
            shallow = Path(td) / "shallow"
            subprocess.run(["git", "clone", "--quiet", "--depth=1",
                            self.repo.as_uri(), str(shallow)], check=True)
            objects = proof.GitObjects(shallow)
            self.assertFalse(objects.has_commit(self.commit))
            head = objects.run("rev-parse", "HEAD")
            shallow_bytes = (shallow / ".git/shallow").read_bytes()
            calls = []
            real_run = subprocess.run

            def transport(args, **kwargs):
                if proof.LOCAL_REMOTE in args:
                    calls.append(args[:])
                    self.assertEqual(args[-4:], ["--no-tags", "--depth=1", proof.LOCAL_REMOTE, self.commit])
                    self.assertNotEqual(Path(args[2]), shallow)
                    args = [self.repo.as_uri() if a == proof.LOCAL_REMOTE else
                            "protocol.file.allow=always" if a == "protocol.https.allow=always" else a
                            for a in args]
                return real_run(args, **kwargs)

            source = dict(repository="bruceblink/forgelab", stage_tag="", commit=self.commit, tree=self.tree)
            with patch.object(proof.subprocess, "run", side_effect=transport):
                self.assertEqual(proof.acquire_local_proof(shallow, source, "experiments/new-module",
                                                         self.inventory), self.read())
            self.assertEqual(len(calls), 1)
            self.assertFalse(Path(calls[0][2]).exists())
            self.assertEqual(objects.run("rev-parse", "HEAD"), head)
            self.assertEqual((shallow / ".git/shallow").read_bytes(), shallow_bytes)
            self.assertFalse(objects.has_commit(self.commit))
            self.assertEqual(objects.run("status", "--porcelain"), b"")

    def test_new_materializer_rejects_fabricated_git_identity(self):
        import reviewed_inputs as reviewed

        source = dict(repository="bruceblink/forgelab", stage_tag="", commit=self.commit, tree=self.tree)
        declaration = dict(source=source, editable_files=[],
                           materialization=dict(kind="repo-module", module_root="experiments/new-module"))
        inventory = dict(module_path="example.com/new", language="go1.27", mod_mode="readonly",
                         files=[{**row, "role": "source"} for row in self.inventory])
        record = dict(format="forgelab-reviewed-local-module-v1", source=source,
                      module_root="experiments/new-module", inventory=inventory)
        with patch.object(reviewed, "ROOT", self.repo):
            self.assertEqual(reviewed.prepare_repo_module(declaration, b"", record),
                             (inventory, self.files))
            for field in ("commit", "tree"):
                fake = {**source, field: "a" * 40}
                with self.subTest(field=field), self.assertRaises(ValueError):
                    reviewed.prepare_repo_module({**declaration, "source": fake}, b"",
                                                 {**record, "source": fake})
            changed = b"package newmodule\nconst Value = 3\n"
            (self.root / "value.go").write_bytes(changed)
            forged = {**inventory, "files": [
                {**row, "bytes": len(changed), "sha256": graph.sha(changed)}
                if row["path"] == "value.go" else row for row in inventory["files"]]}
            with self.assertRaisesRegex(ValueError, "Git blob bytes differ"):
                reviewed.prepare_repo_module(declaration, b"", {**record, "inventory": forged})
            with self.assertRaisesRegex(ValueError, "input bytes differ"):
                reviewed.prepare_repo_module(declaration, b"", record)

    def test_false_commit_tree_or_path(self):
        for args in ({"commit": "a" * 40}, {"tree": "b" * 40}, {"path": "experiments/missing"},
                     {"path": "../new-module"}, {"commit": "HEAD"}):
            with self.subTest(args=args), self.assertRaises(ValueError):
                self.read(**args)

    def test_wrong_bytes_or_file_set(self):
        result = self.read()
        with self.assertRaisesRegex(ValueError, "file set differs"):
            proof.verify_inventory(result, self.inventory[:1])
        with self.assertRaisesRegex(ValueError, "blob bytes differ"):
            proof.verify_inventory(result, [{**self.inventory[0], "sha256": "0" * 64}, self.inventory[1]])
        with self.assertRaisesRegex(ValueError, "blob bytes differ"):
            proof.verify_inventory(result, [{**self.inventory[0], "git_blob": "a" * 40}, self.inventory[1]])

    def test_head_mutation_and_replace_refs_do_not_redefine_source(self):
        before = self.read()
        (self.root / "value.go").write_bytes(b"package newmodule\nconst Value = 2\n")
        self.git("add", ".")
        self.git("commit", "-qm", "different source")
        replacement = self.git("rev-parse", "HEAD").decode().strip()
        self.git("replace", self.commit, replacement)
        self.assertEqual(self.read(), before)
        with self.assertRaisesRegex(ValueError, "root tree mismatch"):
            self.read(commit=replacement)

    def test_nonregular_git_entry_rejected(self):
        (self.root / "link").symlink_to("value.go")
        self.git("add", ".")
        self.git("commit", "-qm", "symlink")
        with self.assertRaisesRegex(ValueError, "nonregular Git subtree entry"):
            self.read(commit=self.git("rev-parse", "HEAD").decode().strip(),
                      tree=self.git("rev-parse", "HEAD^{tree}").decode().strip())


class HistoricalProofTests(unittest.TestCase):
    def test_original_records_from_real_git_objects(self):
        cases = [
            ("4ebf1c065a986751ecbefa97037c34cd150b8613", "e4ecb701ac504098db4baefb304f2ca0a37871b9",
             "experiments/go-errgroup-cancellation", "g2-errgroup-input-20261209.json", "origin_files"),
            ("8e884177deadbfc4fc0ff318f198b6e8a5bfe105", "3e2534fb07a0de18c5ff25869a173d70da80cfbd",
             "runner/contract/fixtures/real-go-module", "g2-real-module-20261209.json", "files"),
        ]
        for commit, tree, path, record, field in cases:
            with self.subTest(commit=commit):
                d = json.loads((ROOT / "docs/audits" / record).read_bytes())
                rows = [{**r, "path": r["path"].removeprefix("src/") if field == "files" else r["path"]}
                        for r in d[field]]
                result = proof.acquire_local_proof(ROOT, dict(repository="bruceblink/forgelab",
                    stage_tag="", commit=commit, tree=tree), path, rows)
                print("G6_GIT_ORIGIN_PROOF", commit, result["subtree"], len(result["files"]), flush=True)


if __name__ == "__main__":
    unittest.main(verbosity=2)
