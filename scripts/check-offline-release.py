#!/usr/bin/env python3
"""F3.7 read-only release preflight. No public promotion path is implemented."""
import argparse
import hashlib
import importlib.util
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
AUDITS = ROOT / "docs/audits"
PARTIAL = "PARTIAL_SOURCE_CANDIDATE_NOT_PUBLICATION_APPROVAL"
CHECKS = (
    "candidate_runtime_identity", "candidate_archive_integrity",
    "corresponding_source_review", "license_notice_review",
    "durable_recipient_download", "retention_and_recovery",
    "pages_preview_e2e", "keystone_entitlement_e2e", "owner_release_approval",
)
HEX = re.compile(r"[0-9a-f]{64}")

def need(ok, message):
    if not ok:
        raise ValueError(message)

def read_json(path):
    p = pathlib.Path(path)
    need(p.is_file() and not p.is_symlink(), "missing or symlink record: "+p.name)
    need(p.stat().st_size <= 256*1024, "record exceeds bound")
    data = p.read_bytes()
    return json.loads(data), hashlib.sha256(data).hexdigest()

def assess(record_path, index_path, evidence_path, candidate_directory=None):
    record, record_sha = read_json(record_path)
    index, index_sha = read_json(index_path)
    evidence, evidence_sha = read_json(evidence_path)
    need(record.get("format") == 1 and record.get("purpose") == "OFFLINE_RELEASE_PREFLIGHT",
         "unknown gate record format")
    need(index.get("format") == 1 and index.get("state") == PARTIAL,
         "unsupported candidate state; approval schema not implemented")
    need(evidence.get("format") == 1 and evidence.get("state") == "PARTIAL_SOURCE_CLOSURE",
         "unsupported closure evidence state")
    binding = record["binding"]
    expected = {
        "index_sha256": index_sha,
        "release_id": index["runtime"]["release_id"],
        "archive_sha256": index["archive_sha256"],
        "runtime_inventory_sha256": index["runtime"]["runtime_inventory_sha256"],
        "closure_evidence_sha256": evidence_sha,
    }
    need(binding == expected and all(HEX.fullmatch(v) for v in expected.values()),
         "gate binding mismatch")
    need(evidence["source_candidate_index_sha256"] == index_sha and
         evidence["source_candidate_release_id"] == binding["release_id"] and
         evidence["source_candidate_archive_sha256"] == binding["archive_sha256"],
         "closure evidence does not bind this candidate")
    checks = record["checks"]
    need(isinstance(checks, dict) and set(checks) == set(CHECKS), "missing/unknown gate")
    blocked = []
    for name in CHECKS:
        c = checks[name]
        need(isinstance(c, dict) and set(c) == {"status","reason","evidence"} and
             c["status"] in ("passed","blocked","not_run") and
             isinstance(c["reason"],str) and c["reason"].strip() and
             isinstance(c["evidence"],list) and c["evidence"] and
             all(isinstance(x,str) and x.strip() for x in c["evidence"]),
             "invalid gate entry: "+name)
        if c["status"] != "passed":
            blocked.append({"gate":name,"status":c["status"],"reason":c["reason"]})
    # This F3.7 evidence explicitly reports the review as incomplete. Status
    # edits cannot promote the partial candidate. No owner-approval token is
    # minted or validated here, nor is any hosting/publication action taken.
    limitations = evidence["limitations"]
    for gate, key in (
        ("corresponding_source_review", "complete_corresponding_source_review"),
        ("license_notice_review", "complete_notice_review"),
        ("durable_recipient_download", "public_source_delivery_verified"),
        ("pages_preview_e2e", "live_pages_preview_test"),
        ("keystone_entitlement_e2e", "live_keystone_test"),
        ("owner_release_approval", "publication_approved"),
    ):
        need(type(limitations[key]) is bool, "invalid evidence flag: "+key)
        need(checks[gate]["status"] != "passed" or limitations[key],
             "gate status contradicts evidence: "+gate)
    verified_bytes = False
    if candidate_directory is not None:
        spec = importlib.util.spec_from_file_location("source_candidate", ROOT/"scripts/source-candidate.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        verified = module.verify(candidate_directory,index_sha,binding["release_id"])
        need(verified["archive_sha256"] == binding["archive_sha256"], "physical archive mismatch")
        verified_bytes = True
    return {
        "status":"BLOCKED",
        "policy":"PARTIAL_CANDIDATE_CANNOT_BE_PUBLISHED",
        "record_sha256":record_sha,
        "binding":binding,
        "blocked":blocked,
        "physical_candidate_verified_this_run":verified_bytes,
        "publication_authorized":False,
    }

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--record",type=pathlib.Path,default=AUDITS/"offline-release-gate-unkernel-v0.3.0-261129-61519ce-20261201.json")
    p.add_argument("--index",type=pathlib.Path,default=AUDITS/"source-candidate-unkernel-v0.3.0-261129-61519ce-20261201.index.json")
    p.add_argument("--evidence",type=pathlib.Path,default=AUDITS/"source-closure-unkernel-v0.3.0-261129-61519ce-20261201.json")
    p.add_argument("--candidate-directory",type=pathlib.Path)
    a = p.parse_args()
    try:
        result=assess(a.record,a.index,a.evidence,a.candidate_directory)
    except (OSError,ValueError,KeyError,TypeError,AttributeError) as e:
        print(json.dumps({"status":"INVALID","reason":str(e),"publication_authorized":False}))
        return 1
    print(json.dumps(result,sort_keys=True))
    # A blocked release is an unsuccessful preflight, not a CI test failure.
    return 2

if __name__=="__main__":
    sys.exit(main())
