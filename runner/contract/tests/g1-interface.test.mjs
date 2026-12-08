import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import {ContractError,manifestCandidate,verifyBinding,verifyArtifact,moduleDigest,validateRequest} from "../validation.mjs";
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url)));
const m=read("../vectors/g1-candidate-20261207/manifest.json");
const registry=read("../vectors/g1-candidate-20261207/registry.json");
const bundle=read("../vectors/g1-candidate-20261207/bundle.json");
const v=read("../vectors/g1-interface-20261208.json");
const raw=x=>new TextEncoder().encode(JSON.stringify(x));
const code=c=>e=>e instanceof ContractError&&e.code===c;
const chunks=()=>bundle.chunks.map((b,index)=>({index,data:Uint8Array.from(Buffer.from(b,"base64"))}));
function wrongGraph(){
  const x=structuredClone(m);
  x.archives.find(a=>a.import_path===v.graph.archive_import_path).imports.push(v.graph.missing_import);
  return x;
}
test("ancestor case collision is rejected at structure layer",async()=>{
  const x=structuredClone(m);x.files.push(v.ancestor_conflict);
  await assert.rejects(()=>manifestCandidate(raw(x)),code("PATH"));
});
test("unbound Manifest digest wins over deeper import fault",async()=>{
  await assert.rejects(()=>verifyBinding(raw(wrongGraph()),registry),code("MANIFEST_DIGEST"));
});
test("rebound graph fault cannot outrank missing or corrupt artifact",async()=>{
  const c=await verifyBinding(raw(wrongGraph()),{...registry,manifest_sha256:v.graph.manifest_sha256});
  await assert.rejects(()=>verifyArtifact(c,[]),code("ARTIFACT_UNAVAILABLE"));
  const bad=chunks();bad[0].data[0]^=1;
  await assert.rejects(()=>verifyArtifact(c,bad),code("ARTIFACT_DIGEST"));
  await assert.rejects(()=>verifyArtifact(c,chunks()),code("IMPORT_UNBOUND"));
});
test("edit payload cap and projected workspace cap are distinct",async()=>{
  const c=await verifyBinding(raw(m),registry);
  const req={contract_version:2,run_id:"budget",experiment:registry.experiment,revision:registry.revision,timeout_ms:1000,
    edits:[{path:v.edit.path,source:"x".repeat(v.edit.exact_utf8_bytes)}]};
  assert.equal(validateRequest(req,[registry]),registry);
  assert.match(await moduleDigest(c,req.edits),/^[0-9a-f]{64}$/);
  req.edits[0].source+="x";
  assert.equal(validateRequest(req,[registry]),registry);
  await assert.rejects(()=>moduleDigest(c,req.edits),code("EDIT_EXPANDED_LIMIT"));
});
test("binding snapshots trusted registry before asynchronous digest",async()=>{
  const b=structuredClone(registry);
  const pending=verifyBinding(raw(m),b);
  b.manifest_sha256="0".repeat(64);
  b.checks.length=0;
  const c=await pending;
  assert.equal(c.manifestSha256,registry.manifest_sha256);
});
test("module projection snapshots all replacement bytes before hashing",async()=>{
  const c=await verifyBinding(raw(m),registry);
  const edits=m.editable_files.map(path=>({path,source:"package app\n"}));
  const expected=await moduleDigest(c,edits);
  const pending=moduleDigest(c,edits);
  edits.at(-1).source="altered during hashing";
  assert.equal(await pending,expected);
});
test("validated artifact exposes a frozen dependency order",async()=>{
  const c=await verifyBinding(raw(m),registry),a=await verifyArtifact(c,chunks());
  assert.deepEqual(a.order,c.order);
  assert.ok(Object.isFrozen(a.order));
  assert.throws(()=>a.order.reverse(),TypeError);
});
