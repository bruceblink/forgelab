// Real reviewed inputs, built by the existing common Module Builder.
// The product selection is the complete reviewed five-experiment set.
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile,writeFile,mkdir,mkdtemp,rename,rm,stat,cp} from "node:fs/promises";
import {resolve,join} from "node:path";
import {tmpdir} from "node:os";
import {pathToFileURL} from "node:url";
import {stageRunnerAssets,stageReviewedAssetSet} from "../stage-runner-assets.mjs";
import {verifyRunnerAssets,verifyRunnerAssetSet} from "../verify-runner-assets.mjs";
import {createAssetCatalog} from "../../web/src/runtime/asset-catalog.mjs";
import compiled from "../../web/src/runtime/catalog.generated.mjs";

const corpus=process.env.FORGELAB_G4_CORPUS;
const reviewed={...JSON.parse(await readFile(new URL("../../docs/audits/g4-runtime-core-20261210.json",import.meta.url))).candidates,
  "stage01":JSON.parse(await readFile(new URL("../../docs/audits/g5-stage01-admission-20261212.json",import.meta.url))).candidate,
  "stage05":JSON.parse(await readFile(new URL("../../docs/audits/g5-stage05-admission-20261212.json",import.meta.url))).candidate,
  "sample-summary-v2":JSON.parse(await readFile(new URL("../../docs/audits/g6-sample-summary-private-candidates-20261225.json",import.meta.url))).candidates.v2};
const originalCatalog=await readFile(new URL("../../web/src/runtime/catalog.generated.mjs",import.meta.url));
const readCatalog=async dir=>(await import(pathToFileURL(join(dir,"catalog.generated.mjs")).href)).default;
const ids=["errgroup-v2","real-module","stage01","stage05","sample-summary-v2"];
const code=e=>e.code==="ARTIFACT_DIGEST";
const missing=async path=>assert.rejects(stat(path),{code:"ENOENT"});

test("G5.4 reviewed five-experiment asset set and exact compiled product authority",async t=>{
  assert(corpus,"FORGELAB_G4_CORPUS must name the real built corpus");
  const tmp=await mkdtemp(join(tmpdir(),"forgelab-g5-multi-assets-"));
  t.after(()=>rm(tmp,{recursive:true,force:true}));
  const product=join(tmp,"product"),dual=join(tmp,"dual"),single=join(tmp,"single");
  const productSummary=await stageRunnerAssets(resolve(corpus),product);
  assert.equal(productSummary.status,"PRODUCT_ASSET_SET_STAGE_VERIFIED");
  assert.deepEqual(await readFile(join(product,"catalog.generated.mjs")),originalCatalog);
  assert.deepEqual(await readCatalog(product),compiled);
  const baseline=await verifyRunnerAssets(join(product,"public"));
  assert.equal(baseline.length,5);
  await stageReviewedAssetSet(resolve(corpus),single,[ids[0]]);
  const singleCatalog=await readCatalog(single);
  assert.deepEqual(singleCatalog,[compiled[0]]);
  // Reversed selection still stages in the fixed reviewed order.
  const summary=await stageReviewedAssetSet(resolve(corpus),dual,[...ids].reverse());
  const entries=await readCatalog(dual),root=join(dual,"public");
  assert.equal(summary.status,"PRIVATE_REVIEWED_ASSET_SET_VERIFIED");
  assert.equal(summary.registration,"NOT_RUN");
  assert.equal(summary.publication,"NOT_AUTHORIZED");
  assert.equal(entries.length,5);
  assert.deepEqual(entries,compiled);
  assert.equal(entries[1].editor,null);
  assert.deepEqual(entries[1].binding.editable_files,[]);
  assert.equal(entries[2].editor,null);
  assert.deepEqual(entries[2].binding.editable_files,[]);
  assert.equal(entries[2].binding.source.repository,"bruceblink/go-sqldb");
  assert.equal(entries[2].binding.source.stage_tag,"stage-01-memory-kv");
  assert.equal(entries[2].binding.packages.length,1);
  assert.equal(entries[2].binding.units.length,3);
  assert.equal(entries[2].binding.targets.length,1);
  assert.equal(entries[2].binding.checks.length,2);
  assert.equal(entries[3].editor,null);
  assert.deepEqual(entries[3].binding.editable_files,[]);
  assert.equal(entries[3].binding.source.repository,"bruceblink/go-sqldb");
  assert.equal(entries[3].binding.source.stage_tag,"stage-05-table");
  assert.equal(entries[3].binding.packages.length,7);
  assert.equal(entries[3].binding.units.length,21);
  assert.equal(entries[3].binding.targets.length,7);
  assert.equal(entries[3].binding.checks.length,47);
  assert.equal(entries[4].editor,null);
  assert.deepEqual(entries[4].binding.editable_files,[]);
  assert.equal(entries[4].binding.source.commit,"0759bc7d02641dc25d7ca6137971ae07a966f2d3");
  assert.equal(entries[4].binding.packages.length,2);
  assert.equal(entries[4].binding.units.length,6);
  assert.equal(entries[4].binding.targets.length,2);
  assert.equal(entries[4].binding.checks.length,2);
  const verified=await verifyRunnerAssetSet(root,entries);
  assert.deepEqual(verified,baseline);
  for(const [i,id] of ids.entries()){
    const v=verified[i],f=reviewed[id];
    assert.equal(v.manifest_sha256,f.manifest_sha256);
    assert.equal(v.artifact_sha256,f.artifact_sha256);
    assert.equal(v.base_module_sha256,f.base_module_sha256);
    assert.equal(v.chunks.length,f.chunks);
  }
  assert.equal(verified[1].editor,null);
  assert.equal(verified[2].editor,null);
  assert.equal(entries[1].binding.packages.length,2);
  assert.equal(entries[1].binding.units.length,7);
  assert.equal(entries[1].binding.targets.length,2);
  assert.equal(entries[1].binding.checks.length,5);
  const assetCatalog=createAssetCatalog(entries,{fetcher:()=>{throw Error("unexpected fetch")}});
  assert.equal(assetCatalog.registry.length,5);
  for(const fixed of entries.slice(1))for(const name of ["starter","solution"])
    await assert.rejects(assetCatalog.readEditor(fixed.binding,name),{code:"EDIT_PATH"});
  console.log("G5_MULTI_ASSET_SET_PASS "+JSON.stringify({
    candidates:verified.map((v,i)=>({experiment:v.experiment,revision:v.revision,manifest:v.manifest_sha256,
      artifact:v.artifact_sha256,base:v.base_module_sha256,chunks:v.chunks.length,editor:v.editor?.path??null,
      packages:entries[i].binding.packages.length,units:entries[i].binding.units.length,
      targets:entries[i].binding.targets.length,checks:entries[i].binding.checks.length})),
    productionCatalogMatchesReviewedSet:true,registration:"COMPILED_CANDIDATE"
  }));

  await t.test("product verifier rejects incomplete sets and a subset cannot authorize the full set",async()=>{
    await assert.rejects(verifyRunnerAssets(join(single,"public")),/mixed runner candidate identities/);
    await assert.rejects(verifyRunnerAssetSet(root,singleCatalog),/mixed runner candidate identities/);
  });
  await t.test("duplicate identities and digests, unsafe and unknown selections fail before staging",async()=>{
    const dest=join(tmp,"unreviewed");
    for(const selection of [[],[ids[0],ids[0]],["unknown"],["../real-module"]]){
      await assert.rejects(stageReviewedAssetSet(corpus,dest,selection),/invalid reviewed candidate selection/);
      await missing(dest);
    }
    for(const catalog of [
      [entries[0],entries[0]],
      [entries[0],{...entries[1],binding:{...entries[1].binding,manifest_sha256:entries[0].binding.manifest_sha256}}],
      [entries[0],{...entries[1],binding:{...entries[1].binding,experiment:entries[0].binding.experiment,revision:entries[0].binding.revision}}]
    ])await assert.rejects(verifyRunnerAssetSet(root,catalog),/duplicate compiled runner identity/);
    await assert.rejects(verifyRunnerAssetSet(root,[{...entries[0],binding:{...entries[0].binding,manifest_sha256:"../escape"}}]),/invalid compiled runner identity/);
  });
  await t.test("missing and extra digest namespaces are rejected, never selected from disk",async()=>{
    const ns=join(root,"runner-v2"),held=join(tmp,"held");
    for(const entry of entries.slice(1)){
      const fixed=join(ns,entry.binding.manifest_sha256);
      await rename(fixed,held);
      try{await assert.rejects(verifyRunnerAssetSet(root,entries),/mixed runner candidate identities/)}
      finally{await rename(held,fixed)}
    }
    const extra=join(ns,"0".repeat(64));
    await mkdir(extra);
    try{await assert.rejects(verifyRunnerAssetSet(root,entries),/mixed runner candidate identities/)}
    finally{await rm(extra,{recursive:true})}
  });
  await t.test("fixed candidate rejects editor binding and unlisted editor files",async()=>{
    for(const [i,entry] of entries.entries()){
      if(i===0)continue;
      const forged=entries.map((e,j)=>j===i?{...e,editor:entries[0].editor}:e);
      await assert.rejects(verifyRunnerAssetSet(root,forged),/fixed runner must not expose editor assets/);
      const extra=join(root,"runner-v2",entry.binding.manifest_sha256,"starter.go.txt");
      await writeFile(extra,"package report");
      try{await assert.rejects(verifyRunnerAssetSet(root,entries),/unexpected runner asset set/)}
      finally{await rm(extra)}
    }
  });
  await t.test("same-size substituted chunk cannot be accepted in the other namespace",async()=>{
    for(const entry of verified.slice(1)){
      const file=join(root,entry.chunks[0].path),original=await readFile(file);
      const other=await readFile(join(root,verified[0].chunks[0].path));
      assert.equal(other.length,original.length);
      assert.notDeepEqual(other,original);
      await writeFile(file,other);
      try{await assert.rejects(verifyRunnerAssetSet(root,entries),code)}
      finally{await writeFile(file,original)}
    }
  });
  await t.test("failed staging of a second real candidate publishes no partial set",async()=>{
    const bad=join(tmp,"bad-corpus"),dest=join(tmp,"failed-stage");
    await cp(corpus,bad,{recursive:true});
    const file=join(bad,"real-module","part-00.bin"),raw=await readFile(file);
    raw[0]^=1;await writeFile(file,raw);
    await assert.rejects(stageReviewedAssetSet(bad,dest,ids),code);
    await missing(dest);
  });
});
