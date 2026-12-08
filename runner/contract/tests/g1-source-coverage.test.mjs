import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import {ContractError,manifestCandidate,verifyBinding,validateRequest,moduleDigest} from "../validation.mjs";

const read=url=>JSON.parse(readFileSync(new URL(url,import.meta.url)));
const baseline=read("../vectors/g1-candidate-20261207/manifest.json");
const registry=read("../vectors/g1-candidate-20261207/registry.json");
const vectors=read("../vectors/g1-source-coverage-20261207.json");
const lock=read("../../platform-environment.lock.json");
const encoder=new TextEncoder();
const raw=x=>encoder.encode(JSON.stringify(x));
const rejected=code=>e=>e instanceof ContractError&&e.code===code;
const SCHEMA=e=>rejected("SCHEMA")(e)&&e.message.includes("unreferenced Go source");

for(const vector of vectors.cases){
  test(vector.id+" unreferenced Go source "+vector.file.path,async()=>{
    const m=structuredClone(baseline);m.files.push(vector.file);
    // The expected digest is independently pinned. Rebinding a synthetic
    // registry must not bypass source coverage. No real artifact is created.
    const b={...registry,manifest_sha256:vector.rebound_manifest_sha256};
    await assert.rejects(()=>manifestCandidate(raw(m)),SCHEMA);
    await assert.rejects(()=>verifyBinding(raw(m),b),SCHEMA);
  });
}
test("original complete module remains admissible at the candidate layer",async()=>{
  const c=await verifyBinding(raw(baseline),registry);
  assert.equal(c.manifestSha256,registry.manifest_sha256);
});
test("frozen edit byte budget is enforced by request and module projection",async()=>{
  const c=await verifyBinding(raw(baseline),registry);
  const path=baseline.editable_files[0];
  const source="x".repeat(lock.runtime.edit_bytes_max);
  const base={contract_version:lock.runtime.contract_version,run_id:"freeze-boundary",experiment:registry.experiment,
    revision:registry.revision,timeout_ms:lock.runtime.timeout_ms_min,edits:[{path,source}]};
  assert.equal(validateRequest(base,[registry]),registry);
  // Request admission accepts the exact edit cap; the fixed fixture's
  // smaller remaining workspace budget rejects this projection separately.
  await assert.rejects(()=>moduleDigest(c,base.edits),rejected("EDIT_EXPANDED_LIMIT"));
  const over={...base,edits:[{path,source:source+"x"}]};
  assert.throws(()=>validateRequest(over,[registry]),rejected("EDIT_LIMIT"));
  await assert.rejects(()=>moduleDigest(c,over.edits),rejected("EDIT_LIMIT"));
});
