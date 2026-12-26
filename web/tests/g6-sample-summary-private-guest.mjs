// Private G6 source-pair acceptance; same Host, Worker, artifact catalog and Guest.
// Never edit the product Registry or treat this test authority as registration.
import {createServer} from "node:http";
import {readFileSync,lstatSync,readdirSync} from "node:fs";
import {createHash} from "node:crypto";
import {once} from "node:events";
import {resolve,join} from "node:path";
import {pathToFileURL,fileURLToPath} from "node:url";
import assert from "node:assert/strict";
import {verifyBinding,verifyArtifact} from "../../runner/contract/validation.mjs";

const repo=new URL("../../",import.meta.url),read=p=>readFileSync(new URL(p,repo));
const sha=b=>createHash("sha256").update(b).digest("hex");
const lock=JSON.parse(read("runner/platform-environment.lock.json"));
const review=JSON.parse(read("docs/audits/g6-sample-summary-private-candidates-20261225.json")).candidates;
const sdk=JSON.parse(read("docs/audits/source-provenance-unkernel-v0.3.0-261129-61519ce-20261201.json")).unkernel;
assert.equal(process.version,"v"+lock.build.node_version);
assert.equal(process.argv.length,4,"usage: node web/tests/g6-sample-summary-private-guest.mjs PRIVATE_PAIR SDK_DIST");
const [pair,sdkRoot]=process.argv.slice(2).map(p=>resolve(p));
const resources=new Map(), add=(path,body,type)=>resources.set(path,{body,type});
function regular(root,path,cap){
  const file=join(root,path),st=lstatSync(file);
  assert(st.isFile()&&st.size<=cap,"invalid reference resource: "+path);
  const raw=readFileSync(file);assert.equal(raw.length,st.size);return raw;
}
const candidates=[];
for(const revision of ["v1","v2"]){
  const root=join(pair,"sample-summary-"+revision);
  const receipt=JSON.parse(regular(root,"verification.json",262144));
  assert.deepEqual(receipt,review[revision]);
  const manifest=regular(root,"manifest.json",262144),m=JSON.parse(manifest);
  const binding=JSON.parse(regular(root,"registry.json",262144));
  const inventory=JSON.parse(read("docs/audits/g6-sample-summary-source-"+revision+"-20261225.json"));
  assert.equal(binding.experiment,"go-sample-summary");assert.equal(binding.revision,revision);
  assert.deepEqual(m.source,{...inventory.source,provenance_file:"provenance/source.json"});
  assert.equal(sha(manifest),receipt.manifest_sha256);
  assert.deepEqual(m.editable_files,[]);
  assert.equal(m.modules.length,0);assert.equal(m.packages.length,2);
  assert.equal(m.compile_units.length,6);assert.equal(m.test_targets.length,2);
  const verifiedBinding=await verifyBinding(manifest,binding);
  const chunks=m.artifact.chunks.map(c=>({index:c.index,data:regular(root,
    "part-"+String(c.index).padStart(2,"0")+".bin",8388608)}));
  const verified=await verifyArtifact(verifiedBinding,chunks);
  assert.equal(verified.baseModuleSha256,receipt.base_module_sha256);
  assert.equal(verified.artifactSha256,receipt.artifact_sha256);
  const prefix="/runner-v2/"+binding.manifest_sha256;
  add(prefix+"/manifest.json",manifest,"application/json");
  for(const c of chunks)add(prefix+"/part-"+String(c.index).padStart(2,"0")+".bin",c.data,"application/octet-stream");
  candidates.push({binding,editor:null});
}
for(const field of ["manifest_sha256","artifact_sha256","base_module_sha256"])
  assert.notEqual(review.v1[field],review.v2[field]);
const v1Chunk=resources.get("/runner-v2/"+review.v1.manifest_sha256+"/part-01.bin").body;
const v2Chunk=resources.get("/runner-v2/"+review.v2.manifest_sha256+"/part-01.bin").body;
assert.equal(v1Chunk.length,v2Chunk.length);
assert.notEqual(sha(v1Chunk),sha(v2Chunk));
const product=(await import(new URL("web/src/runtime/catalog.generated.mjs",repo))).default;
assert.equal(product.length,5);
const registered=product.filter(e=>e.binding.experiment==="go-sample-summary");
assert.deepEqual(registered,[candidates[1]]);
// This catalog exists only within this loopback test fixture; preserve all
// original product bindings and add only the older v1 private revision.
const privateCatalog=[...product,candidates[0]];
add("/web/src/runtime/catalog.generated.mjs",Buffer.from("export default "+JSON.stringify(privateCatalog)+";\n"),"text/javascript");
const assets=new URL("web/dist/assets/",repo);
const workers=readdirSync(assets).filter(p=>/^worker-v2-[A-Za-z0-9_-]+\.js$/.test(p));
assert.equal(workers.length,1,"compiled product Worker required");
const productWorker="/assets/"+workers[0];
const productWorkerBytes=regular(fileURLToPath(assets),workers[0],25*1024*1024);
add(productWorker,productWorkerBytes,"text/javascript");
for(const [path,row] of Object.entries(sdk.vendor_files)){
  const raw=regular(sdkRoot,path,25*1024*1024);
  assert.equal(raw.length,row.bytes);assert.equal(sha(raw),row.sha256);
  if(path.endsWith(".mjs")||path.endsWith(".wasm"))
    add("/vendor/unkernel/"+path,raw,path.endsWith(".wasm")?"application/wasm":"text/javascript");
}
assert.equal(sha(resources.get("/vendor/unkernel/unkernel.wasm").body),lock.runtime.kernel_sha256);
for(const path of ["runner/contract/validation.mjs","runner/contract/schema/manifest.schema.json",
  "runner/contract/schema/request.schema.json","runner/contract/schema/event.schema.json","runner/contract/schema/error-map.json",
  "web/src/runtime/supervisor.mjs","web/src/runtime/verified-guest.mjs","web/src/runtime/worker-v2.mjs",
  "web/src/runtime/asset-catalog.mjs","web/src/runtime/workspace-selection.mjs"])
  add("/"+path,read(path),path.endsWith(".json")?"application/json":"text/javascript");
add("/",Buffer.from("<!doctype html><title>ForgeLab G6 private source pair</title>"),"text/html");
const rejected=[];
const server=createServer((req,res)=>{
  const item=resources.get(req.url);
  if(req.method!=="GET"||!item){rejected.push(req.url);res.writeHead(404).end();return}
  res.writeHead(200,{"Content-Type":item.type,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff",
    "Cross-Origin-Opener-Policy":"same-origin","Cross-Origin-Embedder-Policy":"require-corp"}).end(item.body);
});
const playwright=process.env.FORGELAB_G6_PLAYWRIGHT_ENTRY
  ?await import(pathToFileURL(resolve(process.env.FORGELAB_G6_PLAYWRIGHT_ENTRY)).href):await import("playwright");
server.listen(0,"127.0.0.1");await once(server,"listening");
let browser;
try{
  const executablePath=process.env.FORGELAB_G6_CHROMIUM_EXECUTABLE;
  browser=await playwright.chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage"],
    ...(executablePath?{executablePath}:undefined)});
  assert.equal(browser.version(),lock.build.chromium_version);
  const page=await browser.newPage(),errors=[],external=[];
  const origin="http://127.0.0.1:"+server.address().port;
  page.on("pageerror",error=>errors.push(String(error)));
  await page.route("**/*",route=>{
    if(new URL(route.request().url()).origin!==origin){external.push(route.request().url());return route.abort()}
    return route.continue();
  });
  await page.goto(origin+"/");
  const records=await page.evaluate(async productWorker=>{
    const {createSupervisor}=await import("/web/src/runtime/supervisor.mjs");
    const {createAssetCatalog}=await import("/web/src/runtime/asset-catalog.mjs");
    const {createWorkspaceSelection}=await import("/web/src/runtime/workspace-selection.mjs");
    const entries=(await import("/web/src/runtime/catalog.generated.mjs")).default;
    if(!crossOriginIsolated)throw Error("cross-origin isolation");
    const fixed=createAssetCatalog(entries),selection=createWorkspaceSelection(fixed.registry);
    const bindings=Object.fromEntries(fixed.registry.filter(b=>b.experiment==="go-sample-summary").map(b=>[b.revision,b]));
    const keys=Object.fromEntries(["v1","v2"].map(v=>[v,selection.keysFor(bindings[v])]));
    const results=[];
    for(const [revision,mode] of [["v1","positive-v1"],["v2","positive-v2"],
      ["v2","cross-manifest"],["v2","cross-artifact"],["v1","cross-artifact-reverse"],["v2","rerun-v2"],
      ["v1","product-reject-v1"],["v2","product-positive-v2"]]){
      const binding=bindings[revision],other=bindings[revision==="v1"?"v2":"v1"];
      const prefix="/runner-v2/"+binding.manifest_sha256+"/";
      const otherPrefix="/runner-v2/"+other.manifest_sha256+"/";
      const catalog=createAssetCatalog(entries,{fetcher:(path,options)=>{
        const replace=mode==="cross-manifest"&&path===prefix+"manifest.json"||
          mode.startsWith("cross-artifact")&&path===prefix+"part-01.bin";
        return fetch(replace?path.replace(prefix,otherPrefix):path,options);
      }});
      let constructed=0,terminated=0;
      const supervisor=createSupervisor({
        registry:catalog.registry,readManifest:catalog.readManifest,readChunks:catalog.readChunks,
        createWorker(){
          constructed++;
          const w=new Worker(mode.startsWith("product-")?productWorker:"/web/src/runtime/worker-v2.mjs",{type:"module"});
          const terminate=w.terminate.bind(w);
          w.terminate=()=>{terminated++;return terminate()};
          return w;
        }
      });
      const events=[],phases=[];
      const request=selection.requestFor(binding,"g6-"+mode,120000);
      const terminal=await supervisor.run(request,e=>events.push(e.state),undefined,p=>phases.push(p));
      results.push({revision,mode,terminal,events,phases,constructed,terminated,active:supervisor.active});
    }
    return {keys,results};
  },productWorker);
  assert.notEqual(records.keys.v1.primary,records.keys.v2.primary);
  assert.notEqual(records.keys.v1.fallback,records.keys.v2.fallback);
  assert.notEqual(records.keys.v1.pending,records.keys.v2.pending);
  for(const r of records.results){
    console.log(JSON.stringify(r));
    const result=r.terminal.result;
    assert.equal(r.constructed,1);assert.equal(r.terminated,1);assert.equal(r.active,false);
    assert.deepEqual(r.events,["queued","running",r.terminal.state]);
    assert.equal(result.cleanup.worker_terminate,"called");
    if(r.mode==="product-reject-v1"){
      assert.equal(r.terminal.state,"failed");assert.equal(result.error_code,"RESULT_INVALID");
      assert.equal(result.cleanup.guest_stop,"not_started");assert.equal(result.toolchain_verified,false);
      assert(!r.phases.includes("guest_starting"));
    }else if(r.mode.startsWith("cross-")){
      assert.equal(r.terminal.state,"failed");
      assert.equal(result.error_code,r.mode==="cross-manifest"?"MANIFEST_DIGEST":"ARTIFACT_DIGEST");
      assert.equal(result.cleanup.guest_stop,"not_started");assert.equal(result.toolchain_verified,false);
      assert(!r.phases.includes("guest_starting"));
    }else{
      assert.equal(r.terminal.state,"succeeded");assert.equal(result.exit_code,0);
      assert.equal(result.toolchain_verified,true);assert.equal(result.cleanup.guest_stop,"stopped");
      assert.equal(result.manifest_sha256,review[r.revision].manifest_sha256);
      assert.equal(result.artifact_sha256,review[r.revision].artifact_sha256);
      assert.equal(result.base_module_sha256,review[r.revision].base_module_sha256);
      assert.equal(result.effective_module_sha256,result.base_module_sha256);
      assert.equal(result.compile_units.length,6);
      assert(result.compile_units.every(u=>u.state==="compiled"&&u.exit_code===0));
      assert.equal(result.test_binaries.length,2);
      assert(result.test_binaries.every(b=>b.link_state==="linked"&&b.test_state==="passed"&&b.test_exit_code===0));
      assert.equal(result.checks.length,2);assert(result.checks.every(c=>c.state==="passed"));
      assert.equal(result.output_truncated,false);
      if(r.revision==="v2")assert(result.output.includes("TestFormat/extremes"));
      else assert(!result.output.includes("TestFormat/extremes"));
    }
  }
  const [v1,v2,,,,rerun,,productV2]=records.results;
  assert.deepEqual(v2.terminal.result.compile_units,productV2.terminal.result.compile_units);
  assert.deepEqual(v2.terminal.result.test_binaries,productV2.terminal.result.test_binaries);
  assert.deepEqual(v2.terminal.result.compile_units,rerun.terminal.result.compile_units);
  assert.deepEqual(v2.terminal.result.test_binaries,rerun.terminal.result.test_binaries);
  assert.notDeepEqual(v1.terminal.result.test_binaries,v2.terminal.result.test_binaries);
  assert.equal(errors.length,0,errors.join("; "));assert.equal(external.length,0);
  assert(rejected.every(p=>p==="/favicon.ico"),JSON.stringify(rejected));
  console.log(JSON.stringify({status:"G6_PRIVATE_SOURCE_PAIR_GUEST_PASS",cases:records.results.length,
    chromium:browser.version(),node:process.version,keys:records.keys,
    sdk_files_verified:Object.keys(sdk.vendor_files).length,private_registry_entries:privateCatalog.length,
    product_registry_entries:product.length,registration:"COMPILED_CANDIDATE_V2",product_worker_sha256:sha(productWorkerBytes),offline:"NOT_RUN",
    publication:"NOT_AUTHORIZED"}));
}finally{try{await browser?.close()}finally{server.closeAllConnections();await new Promise(r=>server.close(r))}}
