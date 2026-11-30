import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,writeFile,mkdir,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {makeManifest,digest} from "../offline-manifest.mjs";

async function fixture(t){
  const root=await mkdtemp(join(tmpdir(),"forgelab-manifest-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(join(root,"go-lab"));
  const chunk=Buffer.from("test pack");
  const m=Buffer.from(JSON.stringify({format:1,experiment:"go-errgroup-cancellation",revision:"v1",go:"go1.27.4",arch:"linux/arm64",sha256:digest(chunk),bytes:chunk.length,chunks:[{name:"part-00.bin",bytes:chunk.length,sha256:digest(chunk)}]}));
  const data={"index.html":Buffer.from("html"),"_headers":Buffer.from("headers"),"runtime-assets/manifest.json":Buffer.from("{}"),"runtime-assets/fixture.test":Buffer.from("fixture"),"vendor/unkernel/web.mjs":Buffer.from("sdk"),"vendor/unkernel/unkernel.wasm":Buffer.from("wasm"),"go-lab/starter.go.txt":Buffer.from("starter"),"go-lab/solution.go.txt":Buffer.from("solution"),"go-lab/manifest.json":m,"go-lab/part-00.bin":chunk};
  await writeFile(join(root,"go-lab/manifest.json"),m);await writeFile(join(root,"go-lab/part-00.bin"),chunk);
  const files=Object.entries(data).map(([path,b])=>({path,size:b.length,sha256:digest(b)}));
  const inv={format:1,release:"v0.3.0-261129-61519ce",build_mode:"reference",file_count:files.length,total_bytes:files.reduce((s,f)=>s+f.size,0),files};
  return {root,inv};
}
test("deterministic browser manifest, deployment metadata excluded, template bound",async t=>{
  const {root,inv}=await fixture(t);
  const a=await makeManifest(root,inv);
  inv.files.reverse();const b=await makeManifest(root,inv);
  assert.equal(a.id,b.id);assert.equal(a.id,digest(a.bytes));assert(!a.manifest.files.some(f=>f.path==="_headers"));
  assert.notEqual(a.id,(await makeManifest(root,inv,"a".repeat(64))).id);
});
test("rejects negative-control and unsafe paths",async t=>{
  const {root,inv}=await fixture(t);
  await assert.rejects(makeManifest(root,{...inv,build_mode:"negative_control"}));
  inv.files[0].path="../escape";await assert.rejects(makeManifest(root,inv),/invalid or duplicate/);
});
test("rejects truncated or mutated compiler chunks",async t=>{
  const {root,inv}=await fixture(t);
  await writeFile(join(root,"go-lab/part-00.bin"),"bad");
  await assert.rejects(makeManifest(root,inv));
});
test("rejects incomplete inventory",async t=>{
  const {root,inv}=await fixture(t);
  const f=inv.files.pop();inv.file_count--;inv.total_bytes-=f.size;
  await assert.rejects(makeManifest(root,inv),/chunk mismatch/);
});
