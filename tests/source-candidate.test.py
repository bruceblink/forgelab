import hashlib
import importlib.util
import json
import pathlib
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch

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
        self.registry = self.root/"registry.json"
        self.payload = b"candidate source\n"*31
        (self.src/"input.txt").write_bytes(self.payload)
        self.source_row = {"path":"input.txt","bytes":len(self.payload),"sha256":sc.sha(self.payload)}
        assets = {"index.html":b"<html/>","vendor/unkernel/unkernel.wasm":b"test kernel",
                  "go-lab/manifest.json":b"{}","runtime-assets/fixture.test":b"fixture",
                  "THIRD-PARTY-BROWSER.md":b"notices"}
        assets["runtime-assets/manifest.json"] = self.fixture_manifest(assets)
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
            "unkernel":{"tag":"test-release","kernel_sha256":sc.sha(assets["vendor/unkernel/unkernel.wasm"]),
                        "vendor_files_compared":1,"vendor_files":{"unkernel.wasm":{
                            "bytes":len(assets["vendor/unkernel/unkernel.wasm"]),
                            "sha256":sc.sha(assets["vendor/unkernel/unkernel.wasm"])}}}}))
        self.register([self.catalog.name])
    def register(self, names):
        self.registry.write_bytes(sc.canonical({"format":1,"releases":{"test-release":names}}))
    def write(self,k,v):
        p=self.dist/k; p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(v)
    def build(self,name="out"):
        out=self.root/name
        with patch.object(sc,"AUDITS",self.root),patch.object(sc,"REGISTRY",self.registry):
            r=sc.build(self.src,self.dist,self.inv,out,4096)
        return out,r
    def check(self,out,r,archive=None):
        return sc.verify(out,r["index_sha256"],self.release,archive)
    def fixture_manifest(self, assets, release="test-release", build_mode="reference", **overrides):
        return sc.canonical({"experiment":"go-errgroup-cancellation","revision":"v1",
            "arch":"linux/arm64","go":"go1.27.4","unkernel":release,"build_mode":build_mode,
            "kernel_sha256":sc.sha(assets["vendor/unkernel/unkernel.wasm"]),
            "artifact_sha256":sc.sha(assets["runtime-assets/fixture.test"]),**overrides})
    def write_runtime(self, release="test-release", build_mode="reference", replacements=None, fixture_overrides=None):
        assets = {r["path"]:(self.dist/r["path"]).read_bytes() for r in self.rows}
        assets.update(replacements or {})
        overrides = {"release":release,"build_mode":build_mode,**(fixture_overrides or {})}
        assets["runtime-assets/manifest.json"] = self.fixture_manifest(assets, **overrides)
        for k,v in assets.items(): self.write(k,v)
        self.rows = [{"path":k,"size":len(v),"sha256":sc.sha(v)}
                     for k,v in sorted(assets.items())]
        m = sc.canonical({"format":1,"release":release,"build_mode":build_mode,"files":self.rows})
        self.release = sc.sha(m)
        bootstrap = {"_headers":b"headers","offline-manifest.json":m,
                     "offline-sw.js":("const ID='"+self.release+"'").encode()}
        for k,v in bootstrap.items(): self.write(k,v)
        rows = self.rows+[{"path":k,"size":len(v),"sha256":sc.sha(v)} for k,v in bootstrap.items()]
        self.inv.write_bytes(sc.canonical({"format":1,"release":release,"build_mode":build_mode,
            "files":rows,"file_count":len(rows),"total_bytes":sum(x["size"] for x in rows)}))
    def test_checked_in_registry_pins(self):
        for release,kernel in [
            ("v0.2.0-261127-3b71fa5","a392c07118118e1ba608197a76be87281f9e8ca3e4d5c9a691c787787b02147d"),
            ("v0.3.0-261129-61519ce","041e9575851adc93bd7f3b99a7e5fb00cc94db88326bff521371262de22270e9")]:
            paths=sc.select_catalogs(release)
            rows,evidence=sc.read_catalogs(paths)
            primary=json.loads(evidence[paths[0].name])
            self.assertEqual(primary["unkernel"]["tag"],release)
            self.assertEqual(primary["unkernel"]["kernel_sha256"],kernel)
            self.assertEqual(len(rows),162)
            self.assertIn("unkernel-"+release.rsplit("-",1)[1]+".tar.gz",rows)
        with self.assertRaisesRegex(ValueError,"kernel not covered"):sc.select_catalogs("v0.3.0")
    def test_versioned_default_selection(self):
        old=self.root/"old.json"
        catalog=json.loads(self.catalog.read_bytes())
        old.write_bytes(sc.canonical({**catalog,"unkernel":{"tag":"old-release","kernel_sha256":"0"*64}}))
        registry=self.root/"registry.json"
        registry.write_bytes(sc.canonical({"format":1,"releases":{"test-release":[self.catalog.name],"old-release":[old.name]}}))
        with patch.object(sc,"AUDITS",self.root),patch.object(sc,"REGISTRY",registry):
            out=self.root/"selected"
            result=sc.build(self.src,self.dist,self.inv,out,4096)
            self.assertEqual(set(result["catalog_sha256"]),{self.catalog.name})
            self.write_runtime(release="unknown")
            with self.assertRaisesRegex(ValueError,"kernel not covered"):
                sc.build(self.src,self.dist,self.inv,self.root/"unknown",4096)
            self.assertFalse((self.root/"unknown").exists())
            self.write_runtime(release="old-release")
            with self.assertRaisesRegex(ValueError,"kernel not covered"):
                sc.build(self.src,self.dist,self.inv,self.root/"stale",4096)
            self.assertFalse((self.root/"stale").exists())
    def test_wrong_tag_and_kernel_with_valid_inventory(self):
        self.write_runtime(release="different-release")
        with self.assertRaisesRegex(ValueError,"kernel not covered"):self.build()
        self.write_runtime(replacements={"vendor/unkernel/unkernel.wasm":b"other kernel"})
        with self.assertRaisesRegex(ValueError,"kernel not covered"):self.build()
        self.assertFalse((self.root/"out").exists())
    def test_same_kernel_but_uncovered_vendor_file(self):
        m=json.loads(self.catalog.read_bytes())
        m["unkernel"]["vendor_files"]={"unkernel.wasm":{"bytes":len(b"test kernel"),"sha256":sc.sha(b"test kernel")},
            "web.mjs":{"bytes":len(b"audited sdk"),"sha256":sc.sha(b"audited sdk")}}
        m["unkernel"]["vendor_files_compared"]=2
        self.catalog.write_bytes(sc.canonical(m))
        self.write_runtime(replacements={"vendor/unkernel/web.mjs":b"audited sdk"})
        self.build("good-vendor")
        self.write_runtime(replacements={"vendor/unkernel/web.mjs":b"altered sdk"})
        with self.assertRaisesRegex(ValueError,"vendor files not covered"):self.build()
        self.assertFalse((self.root/"out").exists())
        self.write_runtime(replacements={"vendor/unkernel/web.mjs":b"audited sdk","vendor/unkernel/extra.mjs":b"extra"})
        with self.assertRaisesRegex(ValueError,"vendor files not covered"):self.build()
    def test_missing_vendor_inventory_fails_closed(self):
        m=json.loads(self.catalog.read_bytes())
        m["unkernel"].pop("vendor_files")
        self.catalog.write_bytes(sc.canonical(m))
        with self.assertRaisesRegex(ValueError,"missing or mismatched historical vendor inventory"):self.build()
        self.assertFalse((self.root/"out").exists())

    def test_historical_vendor_inventory_blocks_mixed_sdk(self):
        m=json.loads(self.catalog.read_bytes())
        upstream=m["unkernel"]
        upstream["package_sha256"]="1"*64
        files=upstream.pop("vendor_files")
        files["web.mjs"]={"bytes":len(b"old sdk"),"sha256":sc.sha(b"old sdk")}
        upstream["vendor_files_compared"]=len(files)
        self.catalog.write_bytes(sc.canonical(m))
        registry=self.root/"registry.json"
        record={"format":1,"releases":{"test-release":[self.catalog.name]},
                "historical_vendor_inventories":{"test-release":{
                    "package_sha256":upstream["package_sha256"],
                    "kernel_sha256":upstream["kernel_sha256"],"vendor_files":files}}}
        registry.write_bytes(sc.canonical(record))
        with patch.object(sc,"AUDITS",self.root),patch.object(sc,"REGISTRY",registry):
            self.write_runtime(replacements={"vendor/unkernel/web.mjs":b"old sdk"})
            sc.build(self.src,self.dist,self.inv,self.root/"legacy-good",4096)
            self.write_runtime(replacements={"vendor/unkernel/web.mjs":b"new sdk"})
            with self.assertRaisesRegex(ValueError,"vendor files not covered"):
                sc.build(self.src,self.dist,self.inv,self.root/"legacy-mixed",4096)
            self.assertFalse((self.root/"legacy-mixed").exists())
            record["historical_vendor_inventories"]["test-release"]["package_sha256"]="2"*64
            registry.write_bytes(sc.canonical(record))
            with self.assertRaisesRegex(ValueError,"historical vendor inventory"):
                sc.build(self.src,self.dist,self.inv,self.root/"wrong-legacy-binding",4096)

    def test_supplement_requires_exact_primary(self):
        supplemental=self.root/"supplemental.json"
        supplemental.write_bytes(sc.canonical({"format":1,"state":sc.STATE,"base_catalog":"other.json","inputs":[]}))
        self.register([self.catalog.name,supplemental.name])
        with self.assertRaisesRegex(ValueError,"supplemental catalog not bound"):
            self.build()
        self.assertFalse((self.root/"out").exists())
    def test_catalog_override_api_is_removed(self):
        rogue=self.root/"rogue.json"
        m=json.loads(self.catalog.read_bytes())
        data=b"unregistered input"
        (self.src/"rogue.txt").write_bytes(data)
        m["inputs"]=[{"path":"rogue.txt","bytes":len(data),"sha256":sc.sha(data)}]
        rogue.write_bytes(sc.canonical(m))
        with patch.object(sc,"AUDITS",self.root),patch.object(sc,"REGISTRY",self.registry):
            with self.assertRaises(TypeError):
                sc.build(self.src,self.dist,self.inv,self.root/"keyword",4096,catalogs=(rogue,))
            with self.assertRaises(TypeError):
                sc.build(self.src,self.dist,self.inv,self.root/"positional",4096,(rogue,))
        self.assertFalse((self.root/"keyword").exists())
        self.assertFalse((self.root/"positional").exists())

    def test_unregistered_catalog_cannot_replace_missing_primary(self):
        # Even a perfectly matching alternative in the audit directory
        # cannot substitute for the exact registered filename.
        rogue=self.root/"rogue.json"
        rogue.write_bytes(self.catalog.read_bytes())
        self.catalog.unlink()
        with self.assertRaisesRegex(ValueError,"missing file: catalog.json"):
            self.build()
        self.assertFalse((self.root/"out").exists())

    def test_unregistered_matching_release_cannot_supply_catalog(self):
        rogue=self.root/"rogue.json"
        m=json.loads(self.catalog.read_bytes())
        m["unkernel"]["tag"]="unknown"
        rogue.write_bytes(sc.canonical(m))
        self.write_runtime(release="unknown")
        with self.assertRaisesRegex(ValueError,"kernel not covered by audit"):
            self.build()
        self.assertFalse((self.root/"out").exists())

    def test_registered_cross_version_primary_rejected(self):
        other=self.root/"other.json"
        m=json.loads(self.catalog.read_bytes())
        m["unkernel"]["tag"]="old-release"
        other.write_bytes(sc.canonical(m))
        self.register([other.name])
        with self.assertRaisesRegex(ValueError,"kernel not covered by audit"):
            self.build()
        self.assertFalse((self.root/"out").exists())

    def test_unregistered_catalog_is_not_archived(self):
        rogue=self.root/"rogue.json"
        rogue.write_bytes(self.catalog.read_bytes())
        out,r=self.build()
        self.assertEqual(set(r["catalog_sha256"]),{self.catalog.name})

    def test_negative_control_rejected(self):
        self.write_runtime(build_mode="negative_control")
        with self.assertRaisesRegex(ValueError,"not reference build"):self.build()
        self.assertFalse((self.root/"out").exists())
    def test_outer_reference_cannot_override_negative_fixture(self):
        self.write_runtime(fixture_overrides={"build_mode":"negative_control"})
        with self.assertRaisesRegex(ValueError,"not reference fixture"):self.build()
        self.assertFalse((self.root/"out").exists())

    def test_fixture_manifest_binds_toolchain_and_runtime(self):
        for overrides, message in [
            ({"go":"go1.27.3"}, "fixture build identity mismatch"),
            ({"unkernel":"wrong-release"}, "fixture manifest binding mismatch"),
            ({"artifact_sha256":"0"*64}, "fixture manifest binding mismatch"),
            ({"kernel_sha256":"0"*64}, "fixture manifest binding mismatch"),
        ]:
            with self.subTest(overrides=overrides):
                self.write_runtime(fixture_overrides=overrides)
                with self.assertRaisesRegex(ValueError,message):self.build()
                self.assertFalse((self.root/"out").exists())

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
        with patch.object(sc,"AUDITS",self.root),patch.object(sc,"REGISTRY",self.registry):
            with self.assertRaisesRegex(ValueError,"outside"):
                sc.build(self.src,self.dist,self.inv,self.dist/"nested",4096)
        out,r=self.build()
        with self.assertRaisesRegex(ValueError,"already exists"):self.build()
    def test_source_symlink(self):
        (self.src/"input.txt").unlink()
        (self.root/"other").write_bytes(self.payload)
        (self.src/"input.txt").symlink_to(self.root/"other")
        with self.assertRaisesRegex(ValueError,"symlink rejected"):self.build()

if __name__=="__main__":
    unittest.main(verbosity=2)
