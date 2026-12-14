import {test} from "node:test";
import assert from "node:assert/strict";
import {cp,mkdir,mkdtemp,readFile,writeFile,rm,stat} from "node:fs/promises";
import {execFileSync,spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {resolve,join} from "node:path";
import {tmpdir} from "node:os";
import {fileURLToPath} from "node:url";

const root=fileURLToPath(new URL("../../",import.meta.url));
const dist=resolve(process.env.FORGELAB_REFERENCE_DIST??join(root,"web/dist"));
const sha=b=>createHash("sha256").update(b).digest("hex");

test("Pages preview hook is reference-only, exact branch gated, and audited",async t=>{
  const tmp=await mkdtemp(join(tmpdir(),"forgelab-preview-hook-"));
  t.after(()=>rm(tmp,{recursive:true,force:true}));
  const web=join(tmp,"web"),scripts=join(tmp,"scripts");
  await mkdir(web);await mkdir(scripts);
  await cp(dist,join(web,"dist"),{recursive:true});
  await cp(join(root,"web/offline"),join(web,"offline"),{recursive:true});
  for(const name of ["verify-static-site.mjs","verify-runner-assets.mjs","reviewed-experiments.mjs","reviewed-runner-notices.mjs","product-source-index.mjs","offline-manifest.mjs","prepare-offline-site.mjs","finalize-pages-preview.mjs"]){
    await cp(join(root,"scripts",name),join(scripts,name));
  }
  await mkdir(join(tmp,"runner/contract"),{recursive:true});
  await cp(join(root,"runner/contract/validation.mjs"),join(tmp,"runner/contract/validation.mjs"));
  await cp(join(root,"runner/contract/schema"),join(tmp,"runner/contract/schema"),{recursive:true});
  await cp(join(root,"runner/platform-environment.lock.json"),join(tmp,"runner/platform-environment.lock.json"));
  await mkdir(join(tmp,"docs/audits"),{recursive:true});
  await cp(join(root,"docs/audits/source-provenance-unkernel-v0.3.0-261129-61519ce-20261201.json"),join(tmp,"docs/audits/source-provenance-unkernel-v0.3.0-261129-61519ce-20261201.json"));
  await mkdir(join(tmp,"experiments"),{recursive:true});
  for(const name of ["product-registry.json","runner-notices.json"])
    await cp(join(root,"experiments",name),join(tmp,"experiments",name));
  const registry=JSON.parse(await readFile(join(root,"experiments/product-registry.json"),"utf8"));
  const notices=JSON.parse(await readFile(join(root,"experiments/runner-notices.json"),"utf8"));
  const evidence=new Set();
  for(const e of registry.entries){
    evidence.add(e.source_inventory.record);evidence.add(e.candidate.record);
    if(e.reference_edit)evidence.add(e.reference_edit.record);
  }
  for(const e of notices.source_licenses){evidence.add(e.record);evidence.add(e.file)}
  for(const path of evidence){
    const dest=join(tmp,"docs/audits",path);
    await mkdir(resolve(dest,".."),{recursive:true});
    await cp(join(root,"docs/audits",path),dest);
  }
  await mkdir(join(web,"src/runtime"),{recursive:true});
  await cp(join(root,"web/src/runtime/catalog.generated.mjs"),join(web,"src/runtime/catalog.generated.mjs"));
  const verify=()=>JSON.parse(execFileSync(process.execPath,[join(scripts,"verify-static-site.mjs"),join(web,"dist")],{encoding:"utf8",maxBuffer:4*1024*1024}));
  const hook=(branch,pages)=>spawnSync(process.execPath,[join(scripts,"finalize-pages-preview.mjs")],{env:{...process.env,CF_PAGES:pages,CF_PAGES_BRANCH:branch},encoding:"utf8",maxBuffer:4*1024*1024});
  const original=verify();
  // A valid historical/static artifact cannot authorize an altered source index.
  const indexPath=join(web,"dist/opensource.txt"),indexBytes=await readFile(indexPath);
  try{
    await writeFile(indexPath,Buffer.concat([indexBytes,Buffer.from("unreviewed source reference\n")]));
    const result=spawnSync(process.execPath,[join(scripts,"verify-static-site.mjs"),join(web,"dist")],{encoding:"utf8"});
    assert.notEqual(result.status,0);
    assert.match(result.stderr,/generated source index differs from reviewed product set/);
  }finally{await writeFile(indexPath,indexBytes)}

  for(const name of ["source-candidate.index.json","source-part-00000.bin"]){
    const p=join(web,"dist",name);await writeFile(p,"must not be served");
    const result=spawnSync(process.execPath,[join(scripts,"verify-static-site.mjs"),join(web,"dist")],{encoding:"utf8"});
    assert.notEqual(result.status,0);
    assert.match(result.stderr,/source candidate must stay outside runtime distribution/);
    await rm(p);
  }
  assert.equal(hook("main","1").status,0);
  assert.equal(hook("preview/other","1").status,0);
  assert.notEqual(hook("preview/initial","0").status,0);
  assert.deepEqual(verify(),original);
  await assert.rejects(stat(join(web,"dist/offline-sw.js")),{code:"ENOENT"});
  const built=hook("preview/initial","1");
  assert.equal(built.status,0,built.stderr);
  const record=JSON.parse(built.stdout.trim().split("\n").find(line=>line.startsWith("FORGELAB_OFFLINE_PREVIEW ")).slice("FORGELAB_OFFLINE_PREVIEW ".length));
  const final=verify(),manifest=await readFile(join(web,"dist/offline-manifest.json"));
  assert.equal(record.id,sha(manifest));
  assert.equal(record.worker_sha256,sha(await readFile(join(web,"dist/offline-sw.js"))));
  assert.equal(record.files,final.file_count);assert.equal(record.bytes,final.total_bytes);
  assert.equal(final.file_count,original.file_count+3);
  // An already packaged directory is rejected without deleting or replacing it.
  assert.notEqual(hook("preview/initial","1").status,0);
  assert.deepEqual(verify(),final);
});
