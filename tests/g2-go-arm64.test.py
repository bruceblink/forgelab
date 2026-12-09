#!/usr/bin/env python3
import importlib.util
import io
from pathlib import Path
import tarfile
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("go_audit", ROOT / "scripts/audit-g2-go-arm64.py")
v = importlib.util.module_from_spec(spec)
spec.loader.exec_module(v)


class ArchiveTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / "fixture.tar.gz"

    def create(self, members):
        with tarfile.open(self.path, "w:gz") as archive:
            for name, kind in members:
                member = tarfile.TarInfo(name)
                if kind == "file":
                    data = b"fixed synthetic bytes"
                    member.size = len(data)
                    archive.addfile(member, io.BytesIO(data))
                else:
                    member.type = tarfile.SYMTYPE
                    member.linkname = "go/other"
                    archive.addfile(member)

    def test_regular(self):
        self.create([("go/LICENSE", "file")])
        files, _ = v.scan(self.path)
        self.assertEqual(set(files), {"go/LICENSE"})
        self.assertEqual(files["go/LICENSE"]["bytes"], 21)

    def test_duplicate(self):
        self.create([("go/LICENSE", "file"), ("go/LICENSE", "file")])
        with self.assertRaisesRegex(ValueError, "duplicate tar member"):
            v.scan(self.path)

    def test_unsafe_paths(self):
        for name in ("../escape", "/go/LICENSE", "go/../escape", "go//LICENSE", "go/./LICENSE", "go/back\\slash"):
            with self.subTest(name=name):
                self.create([(name, "file")])
                with self.assertRaisesRegex(ValueError, "unsafe tar member"):
                    v.scan(self.path)

    def test_symlink(self):
        self.create([("go/LICENSE", "link")])
        with self.assertRaisesRegex(ValueError, "unsupported tar member"):
            v.scan(self.path)

    def test_elf(self):
        header = bytearray(20)
        header[:6] = b"\x7fELF\x02\x01"
        header[18:20] = (183).to_bytes(2, "little")
        self.assertTrue(v.elf_arm64(header))
        header[18:20] = (62).to_bytes(2, "little")
        self.assertFalse(v.elf_arm64(header))
        self.assertFalse(v.elf_arm64(b"short"))

    def test_source_mismatch(self):
        with self.assertRaisesRegex(ValueError, "common source tree differs"):
            v.compare({}, {}, {})

    def test_lock_mismatch(self):
        with self.assertRaisesRegex(ValueError, "environment lock mismatch"):
            v.audit(self.path, self.path, {"environment_id": "wrong"})


if __name__ == "__main__":
    unittest.main()
