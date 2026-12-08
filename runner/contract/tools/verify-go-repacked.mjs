// Developer-only cross-language packing replay. The Go reference constructs
// a new synthetic identity from independently checked fixed inputs.
import {readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
import assert from "node:assert/strict";
import {verifyBinding,verifyArtifact} from "../validation.mjs";
const dir=process.argv[2];
assert.ok(dir,"usage: node verify-go-repacked.mjs NEW_GO_REPACK_DIRECTORY");
const names=readdirSync(dir).sort();
assert.deepEqual(names,["A01.json","A02.json","A03.json","A58.json"]);
for(const name of names){
  const v=JSON.parse(readFileSync(join(dir,name)));
  const c=await verifyBinding(new TextEncoder().encode(JSON.stringify(v.manifest)),v.registry);
  const a=await verifyArtifact(c,v.chunks.map((b,index)=>({index,data:Uint8Array.from(Buffer.from(b,"base64"))})));
  assert.equal(a.manifestSha256,v.registry.manifest_sha256);
  assert.equal(a.baseModuleSha256,v.expected_base);
  assert.equal(a.expandedBytes,v.expanded_bytes);
  assert.deepEqual(a.order,c.order);
  console.log("GO-USTAR REPACK ACCEPTED",v.id,a.files.length,a.expandedBytes,a.artifactSha256);
}
console.log("GO-USTAR REPACK PASS",names.length);
