import hashlib
import importlib.util
import json
import pathlib
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("gate",ROOT/"scripts/check-offline-release.py")
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)

class GateTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = pathlib.Path(self.tmp.name)
        self.record=self.root/"record.json"
        self.index=self.root/"index.json"
        self.evidence=self.root/"evidence.json"
        for name,path in [("f37-offline-release-gate.json",self.record),
                          ("f36-source-candidate.index.json",self.index),
                          ("source-closure-f37-20261130.json",self.evidence)]:
            shutil.copyfile(ROOT/"docs/audits"/name,path)

    def assess(self):
        return gate.assess(self.record,self.index,self.evidence)

    def change(self,path,fn):
        obj=json.loads(path.read_bytes());fn(obj)
        path.write_text(json.dumps(obj,sort_keys=True)+"\n")

    def test_real_record_blocks_publication(self):
        result=self.assess()
        self.assertEqual(result["status"],"BLOCKED")
        self.assertFalse(result["publication_authorized"])
        self.assertFalse(result["physical_candidate_verified_this_run"])
        self.assertIn("corresponding_source_review",[c["gate"] for c in result["blocked"]])

    def test_index_change_fails(self):
        self.change(self.index,lambda x:x["runtime"].update(release_id="0"*64))
        with self.assertRaisesRegex(ValueError,"binding mismatch"):self.assess()

    def test_evidence_change_fails(self):
        self.change(self.evidence,lambda x:x["limitations"].update(publication_approved=True))
        with self.assertRaisesRegex(ValueError,"binding mismatch"):self.assess()

    def test_missing_or_unknown_gate_fails(self):
        self.change(self.record,lambda x:x["checks"].pop("pages_preview_e2e"))
        with self.assertRaisesRegex(ValueError,"missing/unknown"):self.assess()

    def test_all_green_status_edit_is_not_approval(self):
        self.change(self.record,lambda x:[c.update(status="passed") for c in x["checks"].values()])
        with self.assertRaisesRegex(ValueError,"contradicts evidence"):self.assess()

    def test_promoted_index_schema_rejected(self):
        self.change(self.index,lambda x:x.update(state="APPROVED"))
        with self.assertRaisesRegex(ValueError,"unsupported candidate state"):self.assess()

    def test_current_version_default_is_blocked(self):
        r=subprocess.run([sys.executable,str(ROOT/"scripts/check-offline-release.py")],
                         capture_output=True,text=True)
        self.assertEqual(r.returncode,2,r.stderr)
        result=json.loads(r.stdout)
        self.assertEqual(result["status"],"BLOCKED")
        self.assertFalse(result["publication_authorized"])
        self.assertEqual(result["binding"]["release_id"],
                         "502d0b4809c0be9cf47dd4da609014f16224411b68434db060736fe6716321ad")

    def test_historical_index_cannot_attest_current_candidate(self):
        aud=ROOT/"docs/audits"
        current=aud/"offline-release-gate-unkernel-v0.3.0-261129-61519ce-20261201.json"
        closure=aud/"source-closure-unkernel-v0.3.0-261129-61519ce-20261201.json"
        with self.assertRaisesRegex(ValueError,"binding mismatch"):
            gate.assess(current,self.index,closure)

    def test_cli_blocked_is_nonzero(self):
        r=subprocess.run([sys.executable,str(ROOT/"scripts/check-offline-release.py"),
            "--record",str(self.record),"--index",str(self.index),"--evidence",str(self.evidence)],
            capture_output=True,text=True)
        self.assertEqual(r.returncode,2,r.stderr)
        self.assertEqual(json.loads(r.stdout)["status"],"BLOCKED")

if __name__=="__main__":
    unittest.main(verbosity=2)
