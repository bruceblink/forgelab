// Asset catalog loader tests: no Guest or production registration implied.
import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {resolve,join} from "node:path";
import {pathToFileURL} from "node:url";
import {createAssetCatalog} from "../src/runtime/asset-catalog.mjs";
import {sha256,verifyBinding,verifyArtifact,ContractError} from "../../runner/contract/validation.mjs";

const binding={experiment:"test-module",revision:"v2",manifest_sha256:"a".repeat(64),editable_files:["src/app.go"]};
const body=new TextEncoder().encode("package app\n");
const editor={path:"src/app.go",starter:{bytes:body.length,sha256:await sha256(body)},
  solution:{bytes:body.length,sha256:await sha256(body)}};
const entry={binding,editor};
const root="/runner-v2/"+binding.manifest_sha256+"/";
const descriptor={experiment:binding.experiment,revision:binding.revision,
  artifact:{bytes:body.length,chunks:[{index:0,bytes:body.length,sha256:await sha256(body)}]}};
const code=expected=>e=>e instanceof ContractError&&e.code===expected;
const stream=(...values)=>new ReadableStream({start(controller){for(const v of values)controller.enqueue(v);controller.close()}});
function harness(fn,entries=[entry]){
  const calls=[];
  const catalog=createAssetCatalog(entries,{fetcher:async(path,options)=>{
    calls.push({path,options});return fn(path,options);
  }});
  return {catalog,calls};
}
test("compiled authority snapshots registry and editor assets",async()=>{
  const input=structuredClone(entry);
  const h=harness(()=>new Response(body),[input]);
  input.binding.manifest_sha256="b".repeat(64);input.editor.starter.bytes=1;
  assert.equal(h.catalog.registry[0].manifest_sha256,binding.manifest_sha256);
  assert(Object.isFrozen(h.catalog.registry[0].editable_files));
  assert.throws(()=>{h.catalog.registry[0].manifest_sha256="c".repeat(64)},TypeError);
  assert.deepEqual(await h.catalog.readEditor(binding,"starter"),{path:editor.path,source:"package app\n"});
  assert.equal(h.calls[0].path,root+"starter.go.txt");
});
test("manifest and chunk requests use only the fixed digest path",async()=>{
  const signal=new AbortController().signal;
  const h=harness(()=>new Response(body));
  assert.deepEqual(await h.catalog.readManifest(binding,signal),body);
  assert.deepEqual(await h.catalog.readChunks(binding,descriptor,signal),[{index:0,data:body}]);
  assert.deepEqual(h.calls.map(c=>c.path),[root+"manifest.json",root+"part-00.bin"]);
  assert(h.calls.every(c=>c.options.redirect==="error"&&c.options.credentials==="same-origin"&&c.options.signal===signal));
});
test("wrong revision or digest never fetches another candidate",async()=>{
  const h=harness(()=>assert.fail("network requested"));
  await assert.rejects(()=>h.catalog.readManifest({...binding,revision:"v1"}),code("MANIFEST_DIGEST"));
  await assert.rejects(()=>h.catalog.readManifest({...binding,manifest_sha256:"b".repeat(64)}),code("MANIFEST_DIGEST"));
  await assert.rejects(()=>h.catalog.readChunks(binding,{...descriptor,revision:"v1"}),code("BINDING_MISMATCH"));
  assert.equal(h.calls.length,0);
});
test("duplicate trusted catalog identity is rejected",()=>{
  assert.throws(()=>createAssetCatalog([entry,entry]),/duplicate compiled identity/);
});
test("missing and interrupted resource streams fail closed",async()=>{
  const unavailable=harness(()=>new Response("missing",{status:404})).catalog;
  await assert.rejects(()=>unavailable.readManifest(binding),code("MANIFEST_UNAVAILABLE"));
  await assert.rejects(()=>unavailable.readChunks(binding,descriptor),code("ARTIFACT_UNAVAILABLE"));
  const lost=harness(()=>new Response(new ReadableStream({start(c){c.error(Error("lost"))}}))).catalog;
  await assert.rejects(()=>lost.readChunks(binding,descriptor),code("ARTIFACT_UNAVAILABLE"));
});
test("manifest declared or streaming excess cannot enter verification",async()=>{
  const header=harness(()=>new Response(body,{headers:{"Content-Length":"262145"}})).catalog;
  await assert.rejects(()=>header.readManifest(binding),code("MANIFEST_SIZE"));
  const streaming=harness(()=>new Response(stream(new Uint8Array(262144),new Uint8Array([1])))).catalog;
  await assert.rejects(()=>streaming.readManifest(binding),code("MANIFEST_SIZE"));
});
test("invalid chunk index/size/total rejected before fetch",async()=>{
  const h=harness(()=>assert.fail("network requested"));
  for(const d of [
    {...descriptor,artifact:{...descriptor.artifact,bytes:body.length+1}},
    {...descriptor,artifact:{bytes:body.length,chunks:[{...descriptor.artifact.chunks[0],index:1}]}},
    {...descriptor,artifact:{bytes:8388609,chunks:[{...descriptor.artifact.chunks[0],bytes:8388609}]}},
    {...descriptor,artifact:{bytes:0,chunks:[]}}
  ])await assert.rejects(()=>h.catalog.readChunks(binding,d),code("ARTIFACT_SIZE"));
  assert.equal(h.calls.length,0);
});
test("short/oversized chunk streams rejected",async()=>{
  for(const data of [body.subarray(0,body.length-1),new Uint8Array(body.length+1)]){
    const h=harness(()=>new Response(data));
    await assert.rejects(()=>h.catalog.readChunks(binding,descriptor),code("ARTIFACT_SIZE"));
  }
});
test("invalid editor asset name never reaches network",async()=>{
  const h=harness(()=>assert.fail("network requested"));
  await assert.rejects(()=>h.catalog.readEditor(binding,"../manifest.json"),code("EDIT_PATH"));
  assert.equal(h.calls.length,0);
});
test("editor digest and strict UTF-8 are independently verified",async()=>{
  const changed=body.slice();changed[0]^=1;
  await assert.rejects(()=>harness(()=>new Response(changed)).catalog.readEditor(binding,"solution"),code("EDIT_CONTENT"));
  const invalid=new Uint8Array([255]),bad=structuredClone(entry);
  bad.editor.solution={bytes:1,sha256:await sha256(invalid)};
  await assert.rejects(()=>harness(()=>new Response(invalid),[bad]).catalog.readEditor(binding,"solution"),code("EDIT_CONTENT"));
});
test("real staged product candidate through catalog and existing G1 verifier",async t=>{
  const staged=process.env.FORGELAB_G4_PRODUCT_STAGE,product=process.env.FORGELAB_G4_PRODUCT_PUBLIC;
  if(!staged&&!product)return t.skip("actual fixed candidate stage/public assets required");
  const dir=resolve(product??join(staged,"public"));
  const {default:entries}=product?await import("../src/runtime/catalog.generated.mjs"):
    await import(pathToFileURL(join(resolve(staged),"catalog.generated.mjs")).href);
  const actual=createAssetCatalog(entries,{fetcher:async path=>new Response(await readFile(join(dir,path.slice(1))))});
  for(const [index,b] of actual.registry.entries()){
    const manifest=await actual.readManifest(b),c=await verifyBinding(manifest,b);
    const v=await verifyArtifact(c,await actual.readChunks(b,c.manifest));
    assert.equal(v.manifestSha256,b.manifest_sha256);
    assert.equal(v.artifactSha256,c.manifest.artifact.sha256);
    if(entries[index].editor===null){
      assert.deepEqual(b.editable_files,[]);
      for(const name of ["starter","solution"])await assert.rejects(actual.readEditor(b,name),code("EDIT_PATH"));
    }else{
      const starter=await actual.readEditor(b,"starter"),solution=await actual.readEditor(b,"solution");
      assert.deepEqual(new TextEncoder().encode(starter.source),v.readFile(starter.path));
      assert.equal(await sha256(new TextEncoder().encode(solution.source)),entries[index].editor.solution.sha256);
    }
  }
  if(product)assert.equal(actual.registry.length,3);
});
