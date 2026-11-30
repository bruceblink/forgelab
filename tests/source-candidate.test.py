import hashlib
import importlib.util
import json
import pathlib
import shutil
import subprocess
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("source_candidate", ROOT/"scripts/source-candidate.py")
sc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sc)

class SourceCandidateTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = pathlib.Path(self.tmp.name)
        self.src = self.root/"sources"; self.src.mkdir()
        self.dist = self.root/"dist"; self.dist.mkdir()
        self.inv = self.root/"runtime-inventory.json"
        self.catalog = self.root/"catalog.json"
        self.payload = b"candidate source\n"*31
        (self.src/"input.txt").write_bytes(self.payload)
        self.source_row = {"path":"input.txt","bytes":len(self.payload),"sha256":sc.sha(self.payload)}
        assets = {"index.html":b"<html/>","vendor/unkernel/unkernel.wasm":b"test kernel",
                  "go-lab/manifest.json":b"{}","runtime-assets/fixture.test":b"fixture",
                  "THIRD-PARTY-BROWSER.md":b"notices"}
        self.rows = [{"path":k,"size":len(v),"sha256":sc.sha(v)} for k,v in sorted(assets.items())]
        for k,v in assets.items(): self.write(k,v)
        m = sc.canonical({"format":1,"release":"test-release","build_mode":"reference","files":self.rows})
        self.release = sc.sha(m)
        bootstrap = {"_headers":b"headers","offline-manifest.json":m,
                     "offline-sw.js":("const ID='"+self.release+"'").encode()}
        for k,v in bootstrap.items(): self.write(k,v)
        rows = self.rows+[{"path":k,"size":len(v),"sha256":sc.sha(v)} for k,v in bootstrap.items()]
        self.inv.write_bytes(sc.canonical({"format":1,"release":"test-release","build_mode":"reference",
            "files":rows,"file_count":len(rows),"total_bytes":sum(x["size"] for x in rows)}))
        self.catalog.write_bytes(sc.canonical({"format":1,"state":sc.STATE,"inputs":[self.source_row],
            "unkernel":{"tag":"test-release","kernel_sha256":sc.sha(assets["vendor/unkernel/unkernel.wasm"])}}))
    def write(self,k,v):
        p=self.dist/k; p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(v)
    def build(self,name="out"):
        out=self.root/name
        r=sc.build(self.src,self.dist,self.inv,out,4096,(self.catalog,))
        return out,r
    def check(self,out,r,archive=None):
        return sc.verify(out,r["index_sha256"],self.release,archive)
    def test_roundtrip_and_determinism(self):
        out,r=self.build();out2,r2=self.build("again")
        self.assertEqual(r,r2)
        self.assertEqual((out/sc.INDEX).read_bytes(),(out2/sc.INDEX).read_bytes())
        result=self.check(out,r,self.root/"archive.tar")
        self.assertEqual(sc.hash_file(self.root/"archive.tar"),result["archive_sha256"])
        self.assertEqual(result["parts"],len(r["parts"]))
    def test_missing_part_and_extra_part(self):
        out,r=self.build()
        p=out/r["parts"][0]["path"]; data=p.read_bytes();p.unlink()
        with self.assertRaisesRegex(ValueError,"missing or extra"): self.check(out,r)
        p.write_bytes(data);(out/"unexpected").write_bytes(b"x")
        with self.assertRaisesRegex(ValueError,"missing or extra"):self.check(out,r)
    def test_same_length_corruption_and_swapped_parts(self):
        out,r=self.build()
        p=out/r["parts"][0]["path"];q=out/r["parts"][1]["path"]
        a=p.read_bytes();b=q.read_bytes()
        p.write_bytes(bytes([a[0]^1])+a[1:])
        with self.assertRaisesRegex(ValueError,"part digest"):self.check(out,r,self.root/"bad.tar")
        self.assertFalse((self.root/"bad.tar").exists())
        p.write_bytes(b);q.write_bytes(a)
        with self.assertRaises(ValueError):self.check(out,r)
    def test_wrong_index_and_release(self):
        out,r=self.build()
        with self.assertRaisesRegex(ValueError,"index digest"):sc.verify(out,"0"*64,self.release)
        with self.assertRaisesRegex(ValueError,"wrong runtime"):sc.verify(out,r["index_sha256"],"0"*64)
    def test_source_corruption_and_unlisted_runtime(self):
        (self.src/"input.txt").write_bytes(b"X"+self.payload[1:])
        with self.assertRaisesRegex(ValueError,"digest mismatch"):self.build()
        self.assertFalse((self.root/"out").exists())
        (self.src/"input.txt").write_bytes(self.payload)
        self.write("extra.bin",b"x")
        with self.assertRaisesRegex(ValueError,"runtime inventory not complete"):self.build()
    def test_forbidden_output_and_existing_output(self):
        with self.assertRaisesRegex(ValueError,"outside"):sc.build(self.src,self.dist,self.inv,self.dist/"nested",4096,(self.catalog,))
        out,r=self.build()
        with self.assertRaisesRegex(ValueError,"already exists"):self.build()
    def test_source_symlink(self):
        (self.src/"input.txt").unlink()
        (self.root/"other").write_bytes(self.payload)
        (self.src/"input.txt").symlink_to(self.root/"other")
        with self.assertRaisesRegex(ValueError,"symlink rejected"):self.build()

if __name__=="__main__":
    unittest.main(verbosity=2)
