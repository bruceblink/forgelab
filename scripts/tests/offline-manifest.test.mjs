// Real, immutable v2 reference distribution. No synthetic executable.
import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,writeFile,cp,rm,mkdir} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve,dirname} from "node:path";
import {makeManifest,digest,inventory} from "../offline-manifest.mjs";

const root=resolve(process.env.FORGELAB_REFERENCE_DIST??"web/dist");
const inv=()=>inventory(root);
async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),"forgelab-v2-offline-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  await cp(root,dir,{recursive:true});
  return {root:dir,inv:inventory(dir)};
}
test("deterministic format 3 offline manifest binds runner set and template",async()=>{
  const original=inv(),a=await makeManifest(root,original);
  const reordered=structuredClone(original);reordered.files.reverse();
  const b=await makeManifest(root,reordered);
  assert.equal(a.id,b.id);assert.equal(a.id,digest(a.bytes));
  assert.equal(a.manifest.format,3);assert.equal(a.manifest.contract_version,2);
  assert.deepEqual(a.manifest.runners,original.runners);
  assert(!a.manifest.files.some(f=>f.path==="_headers"));
  assert(!a.manifest.files.some(f=>/^(runtime-assets|go-lab)\//.test(f.path)));
  assert.notEqual(a.id,(await makeManifest(root,original,"a".repeat(64))).id);
});
test("rejects negative-control, old format and unsafe paths",async()=>{
  const original=inv();
  await assert.rejects(makeManifest(root,{...original,build_mode:"negative_control"}));
  await assert.rejects(makeManifest(root,{...original,format:1}));
  await assert.rejects(makeManifest(root,{...original,format:2}));
  await assert.rejects(makeManifest(root,{...original,runner:original.runners[0]}),/legacy single-runner/);
  const invalid=structuredClone(original);invalid.files[0].path="../escape";
  await assert.rejects(makeManifest(root,invalid),/invalid or duplicate/);
});
test("rejects mutated physical chunk against a valid inventory",async t=>{
  const f=await fixture(t),part=f.inv.runners[0].chunks[0].path;
  await writeFile(join(f.root,part),"bad");
  await assert.rejects(makeManifest(f.root,f.inv),/physical inventory mismatch/);
});
test("rejects incomplete inventory and forged runner binding",async()=>{
  const original=inv(),missing=structuredClone(original);
  const n=missing.files.findIndex(f=>f.path===missing.runners[0].chunks[0].path);
  const [row]=missing.files.splice(n,1);missing.file_count--;missing.total_bytes-=row.size;
  await assert.rejects(makeManifest(root,missing),/physical inventory mismatch/);
  const forged=structuredClone(original);forged.runners[0].artifact_sha256="0".repeat(64);
  await assert.rejects(makeManifest(root,forged),/runner identity set differs/);
});
test("rejects additional legacy and mixed-identity runtime files",async t=>{
  const f=await fixture(t);
  const old=join(f.root,"runtime-assets","fixture.test");
  await mkdir(dirname(old),{recursive:true});await writeFile(old,"legacy");
  assert.throws(()=>inventory(f.root),/legacy or non-product files/);
  await rm(dirname(old),{recursive:true});
  const other=join(f.root,"runner-v2","0".repeat(64));
  await mkdir(other);await writeFile(join(other,"manifest.json"),"{}");
  assert.throws(()=>inventory(f.root),/mixed runner candidate identities/);
});
