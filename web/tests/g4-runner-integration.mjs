// G4/G5.3 integration: real Supervisor, product Worker and verified Guest.
// Serve fixed candidate bytes on loopback only. No product deployment.
import {createServer} from "node:http";
import {readFileSync,lstatSync,readdirSync} from "node:fs";
import {createHash} from "node:crypto";
import {once} from "node:events";
import {resolve,join} from "node:path";
import {pathToFileURL} from "node:url";
import assert from "node:assert/strict";
import {canonical,verifyBinding,verifyArtifact} from "../../runner/contract/validation.mjs";

const repo=new URL("../../",import.meta.url),read=p=>readFileSync(new URL(p,repo));
const sha=b=>createHash("sha256").update(b).digest("hex");
const lock=JSON.parse(read("runner/platform-environment.lock.json"));
const fixed=JSON.parse(read("docs/audits/g3-module-bundle-20261209.json")).bundles;
const sdk=JSON.parse(read("docs/audits/source-provenance-unkernel-v0.3.0-261129-61519ce-20261201.json")).unkernel;
assert.equal(process.version,"v"+lock.build.node_version);
const stage05Product=process.argv[4]==="--stage05-product";
assert(process.argv.length===4||(process.argv.length===5&&stage05Product),
  "usage: node web/tests/g4-runner-integration.mjs CANDIDATE_CORPUS SDK_DIRECTORY [--stage05-product]");
const [corpus,sdkRoot]=process.argv.slice(2,4).map(p=>resolve(p));
const resources=new Map();
const add=(path,body,type)=>resources.set(path,{body,type});
function regular(root,path,cap){
  const file=join(root,path),st=lstatSync(file);
  assert(st.isFile()&&st.size<=cap,"invalid reference resource: "+path);
  const raw=readFileSync(file);assert.equal(raw.length,st.size);return raw;
}
const candidates=[];
const sourceIdentity={
  "errgroup-v2":{experiment:"go-errgroup-cancellation",revision:"v2",previous:"errgroup",
    commit:"4ebf1c065a986751ecbefa97037c34cd150b8613",tree:"e4ecb701ac504098db4baefb304f2ca0a37871b9",
    editable:["src/taskgroup/run.go"]},
  "real-module":{experiment:"g3-real-module-reference",revision:"candidate-20261209",previous:"real-module",
    commit:"8e884177deadbfc4fc0ff318f198b6e8a5bfe105",tree:"3e2534fb07a0de18c5ff25869a173d70da80cfbd",
    editable:[]},
  "stage01":{experiment:"go-sqldb-stage01",revision:"candidate-20261209",previous:"stage01",
    repository:"bruceblink/go-sqldb",stageTag:"stage-01-memory-kv",
    commit:"66c799227429ca9b52a291413614dd8b79a61bf1",tree:"4a3f7dcdb7507084a399ca3450fa8b16367d4a0c",
    editable:[]}
};
// Stage 05 is a fixed product entry. The separate case group exercises
// its actual compiled Worker; only the altered revision remains unregistered.
sourceIdentity.stage05={
  experiment:"go-sqldb-stage05",revision:"candidate-20261209",previous:"stage05",
  repository:"bruceblink/go-sqldb",stageTag:"stage-05-table",
  commit:"7196d7fdfe513368f12ff87266100bc4945d2f73",tree:"aa947c406017d8fa637f31b5751331cdb3c1f998",
  editable:[]
};
for(const [id,identity] of Object.entries(sourceIdentity)){
  const root=join(corpus,id),prefix="/candidates/"+id;
  const record=JSON.parse(regular(root,"verification.json",262144));
  const manifest=regular(root,"manifest.json",262144),m=JSON.parse(manifest);
  const binding=JSON.parse(regular(root,"registry.json",262144));
  const prior=fixed[identity.previous];
  // Bind to the reviewed G2/G3 source and expected graph, not an old
  // compressed archive that would silently forbid a new tool identity.
  // The common builder produces this private candidate; both Host and
  // Worker independently validate its actual artifact and fixed binding.
  assert.equal(record.status,"G1_BYTES_VERIFIED");
  assert.equal(record.registration,"NOT_RUN");
  assert.equal(sha(manifest),record.manifest_sha256);
  assert.equal(binding.manifest_sha256,record.manifest_sha256);
  assert.equal(m.artifact.sha256,record.artifact_sha256);
  assert.equal(record.base_module_sha256,prior.base_module_sha256);
  assert.deepEqual(record.order,prior.order);
  for(const k of ["packages","units","targets","checks"])assert.equal(record[k],prior[k]);
  assert.equal(m.experiment,identity.experiment);assert.equal(m.revision,identity.revision);
  assert.equal(m.source.repository,identity.repository??"bruceblink/forgelab");
  if(id==="stage01"||id==="stage05"){
    assert.equal(m.source.stage_tag,identity.stageTag);
    for(const k of ["manifest_sha256","artifact_sha256","base_module_sha256"])assert.equal(record[k],prior[k]);
    if(id==="stage01"){assert.equal(record.units,3);assert.equal(record.targets,1);assert.equal(record.checks,2)}
    else{
      assert.deepEqual(record,Object.fromEntries(Object.entries(prior).filter(([k])=>k!=="host_reference")));
      assert.equal(record.packages,7);assert.equal(record.units,21);
      assert.equal(record.targets,7);assert.equal(record.checks,47);
      assert(!m.files.some(f=>f.path.includes("history_check.go")));
    }
  }
  assert.equal(m.source.commit,identity.commit);assert.equal(m.source.tree,identity.tree);
  assert.deepEqual(m.editable_files,identity.editable);
  assert.equal(m.files.some(f=>f.path==="tool/editcheck"&&f.role==="tool"),Boolean(identity.editable.length));
  fixed[id]=record;
  add(prefix+"/manifest.json",manifest,"application/json");
  for(const chunk of m.artifact.chunks){
    const file="part-"+String(chunk.index).padStart(2,"0")+".bin",raw=regular(root,file,8388608);
    assert.equal(raw.length,chunk.bytes);assert.equal(sha(raw),chunk.sha256);
    add(prefix+"/"+file,raw,"application/octet-stream");
  }
  candidates.push({id,prefix,binding});
}
const originRecord=JSON.parse(read("docs/audits/g2-errgroup-input-20261209.json"));
const replacement=regular(corpus,"solution-edit.go.txt",65536);
assert.equal(replacement.length,originRecord.reference_edit.bytes);
assert.equal(sha(replacement),originRecord.reference_edit.sha256);
const fixedEdit={path:originRecord.reference_edit.path,source:new TextDecoder("utf-8",{fatal:true}).decode(replacement)};
for(const [path,row] of Object.entries(sdk.vendor_files)){
  const raw=regular(sdkRoot,path,25*1024*1024);
  assert.equal(raw.length,row.bytes);assert.equal(sha(raw),row.sha256);
  if(path.endsWith(".mjs")||path.endsWith(".wasm"))
    add("/vendor/unkernel/"+path,raw,path.endsWith(".wasm")?"application/wasm":"text/javascript");
}
assert.equal(sha(resources.get("/vendor/unkernel/unkernel.wasm").body),lock.runtime.kernel_sha256);
for(const path of ["runner/contract/validation.mjs","runner/contract/schema/manifest.schema.json",
  "runner/contract/schema/request.schema.json","runner/contract/schema/event.schema.json","runner/contract/schema/error-map.json",
  "web/src/runtime/supervisor.mjs","web/src/runtime/verified-guest.mjs","web/src/runtime/worker-v2.mjs","web/src/runtime/asset-catalog.mjs"])
  add("/"+path,read(path),path.endsWith(".json")?"application/json":"text/javascript");
// Compile the private test authority into a fixed module BEFORE the
// loopback server starts. Only the test fixture serves these bytes; the
// actual product bundle imports its own generated catalog at build time.
const privateCatalog=candidates.map(c=>({binding:c.binding,editor:null}));
add("/web/src/runtime/catalog.generated.mjs",Buffer.from("export default "+JSON.stringify(privateCatalog)+";\n"),"text/javascript");
const productEntries=(await import(new URL("web/src/runtime/catalog.generated.mjs",repo))).default;
assert.equal(productEntries.length,4);
for(const c of candidates){
  const entry=productEntries.find(e=>e.binding.experiment===c.binding.experiment);
  assert.deepEqual(entry?.binding,c.binding);
}
// Product registration is exact. A valid alternate revision of each fixed
// candidate passes Host-side artifact validation but is absent from the
// compiled product catalog and must be rejected by the actual product Worker.
async function addUnregisteredAlias(id,aliasId,prefix){
  const original=candidates.find(c=>c.id===id);
  const alternate=JSON.parse(resources.get(original.prefix+"/manifest.json").body);
  alternate.revision="unregistered-test-20261212";
  const manifest=Buffer.from(canonical(alternate));
  const binding={...original.binding,revision:alternate.revision,manifest_sha256:sha(manifest)};
  const candidate=await verifyBinding(manifest,binding);
  const chunks=alternate.artifact.chunks.map(c=>({index:c.index,data:resources.get(
    original.prefix+"/part-"+String(c.index).padStart(2,"0")+".bin").body}));
  const verified=await verifyArtifact(candidate,chunks);
  assert.equal(verified.artifactSha256,fixed[id].artifact_sha256);
  assert.equal(verified.baseModuleSha256,fixed[id].base_module_sha256);
  assert(!productEntries.some(e=>e.binding.experiment===binding.experiment&&e.binding.revision===binding.revision));
  add(prefix+"/manifest.json",manifest,"application/json");
  for(const {index,data} of chunks)add(prefix+"/part-"+String(index).padStart(2,"0")+".bin",data,"application/octet-stream");
  candidates.push({id:aliasId,prefix,binding});
}
await addUnregisteredAlias("real-module","unregistered","/candidates/unregistered");
await addUnregisteredAlias("stage01","stage01-unregistered","/candidates/stage01-unregistered");
await addUnregisteredAlias("stage05","stage05-unregistered","/candidates/stage05-unregistered");
const assets=new URL("web/dist/assets/",repo);
const workerFiles=readdirSync(assets).filter(p=>/^worker-v2-[A-Za-z0-9_-]+\.js$/.test(p));
assert.equal(workerFiles.length,1,"built product Worker required");
const workerFile=workerFiles[0],productWorker="/assets/"+workerFile;
const productWorkerBytes=regular(resolve(assets.pathname),workerFile,25*1024*1024);
add(productWorker,productWorkerBytes,"text/javascript");
console.log(JSON.stringify({product_worker:workerFile,worker_sha256:sha(productWorkerBytes),private_registry_entries:privateCatalog.length,product_registry_entries:productEntries.length}));
add("/",Buffer.from("<!doctype html><title>ForgeLab G5.3 actual integration</title>"),"text/html");
const rejected=[];
const server=createServer((req,res)=>{
  const item=resources.get(req.url);
  if(req.method!=="GET"||!item){rejected.push(req.url);res.writeHead(404).end();return}
  res.writeHead(200,{"Content-Type":item.type,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff",
    "Cross-Origin-Opener-Policy":"same-origin","Cross-Origin-Embedder-Policy":"require-corp"}).end(item.body);
});
const playwright=process.env.FORGELAB_G4_PLAYWRIGHT_ENTRY
  ?await import(pathToFileURL(resolve(process.env.FORGELAB_G4_PLAYWRIGHT_ENTRY)).href):await import("playwright");
server.listen(0,"127.0.0.1");await once(server,"listening");
let browser;
try{
  browser=await playwright.chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
  assert.equal(browser.version(),lock.build.chromium_version);
  const page=await browser.newPage(),errors=[],external=[];
  const origin="http://127.0.0.1:"+server.address().port;
  page.on("pageerror",error=>errors.push(String(error)));
  await page.route("**/*",route=>{
    if(new URL(route.request().url()).origin!==origin){external.push(route.request().url());return route.abort()}
    return route.continue();
  });
  await page.goto(origin+"/");
  const records=await page.evaluate(async ({candidates,fixedEdit,productWorker,stage05Product})=>{
    const {createSupervisor}=await import("/web/src/runtime/supervisor.mjs");
    if(!crossOriginIsolated)throw Error("cross-origin isolation");
    const results=[];
    const byIdentity=b=>candidates.find(c=>c.binding.experiment===b.experiment&&c.binding.revision===b.revision);
    async function bounded(path,cap,signal){
      const r=await fetch(path,{credentials:"same-origin",redirect:"error",signal});
      if(!r.ok||!r.body)throw Error("resource unavailable");
      const reader=r.body.getReader(),parts=[];let size=0;
      try{for(;;){const {done,value}=await reader.read();if(done)break;
        size+=value.byteLength;if(size>cap)throw Error("resource limit");parts.push(value)
      }}finally{reader.releaseLock()}
      const raw=new Uint8Array(size);let offset=0;
      for(const part of parts){raw.set(part,offset);offset+=part.byteLength}
      return raw;
    }
    for(const {id,mode} of stage05Product?[
      {id:"stage05",mode:"product-stage05"},
      {id:"stage05-unregistered",mode:"product-unregistered-stage05"},
      {id:"stage05",mode:"product-stage05-tamper"},
      {id:"stage05",mode:"product-stage05-cancel-at-compile"},
      {id:"stage05",mode:"product-stage05-rerun"}
    ]:[
      {id:"errgroup-v2",mode:"starter"},{id:"real-module",mode:"multi-package"},
      {id:"errgroup-v2",mode:"tamper"},{id:"real-module",mode:"cancel-at-compile"},{id:"real-module",mode:"rerun"},
      ...["solution","syntax","unbound-import","build-constraint","wrong-package"]
        .map(mode=>({id:"errgroup-v2",mode})),
      {id:"unregistered",mode:"product-unregistered"},
      {id:"stage01-unregistered",mode:"product-unregistered-stage01"},
      {id:"real-module",mode:"product-fixed"},
      {id:"stage01",mode:"product-stage01"},
      {id:"stage01",mode:"product-stage01-tamper"},
      {id:"stage01",mode:"product-stage01-cancel-at-compile"},
      {id:"stage01",mode:"product-stage01-rerun"},
      {id:"errgroup-v2",mode:"product-binding-mismatch"},
      {id:"errgroup-v2",mode:"product-solution"}
    ]){
      let constructed=0,terminated=0;
      const workerMessages=[];
      const binding=candidates.find(c=>c.id===id).binding,controller=new AbortController();
      const supervisor=createSupervisor({
        registry:candidates.map(c=>c.binding),
        readManifest:(b,signal)=>bounded(byIdentity(b).prefix+"/manifest.json",262144,signal),
        readChunks:async(b,m,signal)=>{
          const chunks=[];
          for(const c of m.artifact.chunks)chunks.push({index:c.index,data:await bounded(
            byIdentity(b).prefix+"/part-"+String(c.index).padStart(2,"0")+".bin",c.bytes,signal)});
          if(mode==="tamper"||mode==="product-stage01-tamper"||mode==="product-stage05-tamper")chunks[0].data[100]^=1;
          return chunks;
        },
        createWorker(){
          constructed++;
          const w=new Worker(mode.startsWith("product-")?productWorker:"/web/src/runtime/worker-v2.mjs",{type:"module"});
          w.addEventListener("message",({data})=>workerMessages.push({kind:data.kind,...(data.code?{code:data.code}:{})}));
          if(mode==="product-binding-mismatch"){
            const post=w.postMessage.bind(w);
            w.postMessage=(command,transfer)=>{
              // Same exact registered identity and valid artifact; only
              // the supplied binding is different. Old verifyBinding
              // ignored unknown binding fields. The new authority must
              // reject the entire contradictory dispatch.
              command.binding={...command.binding,unexpected:true};
              post(command,transfer);
            };
          }
          const terminate=w.terminate.bind(w);
          w.terminate=()=>{terminated++;return terminate()};
          return w;
        }
      });
      const events=[],phases=[];
      const req={contract_version:2,run_id:"g4-"+mode,experiment:binding.experiment,
        revision:binding.revision,timeout_ms:120000,edits:[]};
      if(["solution","product-solution","syntax","unbound-import","build-constraint","wrong-package"].includes(mode)){
        const source=mode==="solution"||mode==="product-solution"?fixedEdit.source:mode==="syntax"?"package taskgroup\nfunc Broken( {":
          mode==="unbound-import"?'package taskgroup\nimport "net/http"\n':
          mode==="build-constraint"?"//go:build windows\n\n"+fixedEdit.source:
          fixedEdit.source.replace("package taskgroup","package main");
        req.edits=[{path:fixedEdit.path,source}];
      }
      const terminal=await supervisor.run(req,e=>events.push(e),controller.signal,p=>{
        phases.push(p);if((mode==="cancel-at-compile"||mode==="product-stage01-cancel-at-compile"||mode==="product-stage05-cancel-at-compile")&&p==="compile")controller.abort();
      });
      results.push({id,mode,terminal,events:events.map(e=>e.state),phases,workerMessages,constructed,terminated,active:supervisor.active});
    }
    return results;
  },{candidates,fixedEdit,productWorker,stage05Product});
  for(const r of records){
    // Preserve actual terminal evidence even when a later assertion fails.
    console.log(JSON.stringify(r));
    assert.equal(r.constructed,1);assert.equal(r.terminated,1);assert.equal(r.active,false);
    assert.deepEqual(r.events,["queued","running",r.terminal.state]);
    const e=r.terminal,result=e.result,b=candidates.find(c=>c.id===r.id).binding;
    assert.equal(result.cleanup.worker_terminate,"called");
    assert.equal(result.compile_units.length,b.units.length);assert.equal(result.test_binaries.length,b.targets.length);
    assert.equal(result.checks.length,b.checks.length);
    if(["product-unregistered","product-unregistered-stage01","product-unregistered-stage05","product-binding-mismatch"].includes(r.mode)){
      assert.equal(e.state,"failed");assert.equal(result.error_code,"RESULT_INVALID");
      assert.equal(result.cleanup.guest_stop,"not_started");
      assert.equal(result.toolchain_verified,false);assert.equal(result.exit_code,null);
      assert(result.compile_units.every(u=>u.state==="not_run"));
      assert(result.test_binaries.every(t=>t.link_state==="not_run"&&t.test_state==="not_run"));
      assert.deepEqual(r.workerMessages,[{kind:"preflight_failure",code:"RESULT_INVALID"},{kind:"done"}]);
      assert(!r.phases.includes("guest_starting"));
    }else if(r.mode==="tamper"||r.mode==="product-stage01-tamper"||r.mode==="product-stage05-tamper"){
      assert.equal(e.state,"failed");assert.equal(result.error_code,"ARTIFACT_DIGEST");
      assert.equal(result.cleanup.guest_stop,"not_started");assert(!result.artifact_sha256);
    }else if(r.mode==="cancel-at-compile"||r.mode==="product-stage01-cancel-at-compile"||r.mode==="product-stage05-cancel-at-compile"){
      assert.equal(e.state,"cancelled");assert.equal(result.error_code,"ABORTED");
      assert.equal(result.cleanup.guest_stop,"unconfirmed");
      assert(result.compile_units.some(u=>u.state==="interrupted"));
    }else if(["syntax","unbound-import","build-constraint","wrong-package"].includes(r.mode)){
      const codes={syntax:"COMPILE_SYNTAX","unbound-import":"IMPORT_UNBOUND",
        "build-constraint":"EDIT_CONSTRAINT","wrong-package":"EDIT_CONSTRAINT"};
      assert.equal(e.state,"failed");assert.equal(result.error_code,codes[r.mode]);
      assert.equal(result.cleanup.guest_stop,"stopped");
      assert(result.compile_units.every(u=>u.state==="not_run"));
      assert.equal(result.exit_code,null);assert(!result.effective_module_sha256);
    }else{
      assert.equal(result.manifest_sha256,fixed[r.id].manifest_sha256);
      assert.equal(result.artifact_sha256,fixed[r.id].artifact_sha256);
      assert.equal(result.base_module_sha256,fixed[r.id].base_module_sha256);
      if(r.mode==="solution"||r.mode==="product-solution"){
        assert.equal(result.effective_module_sha256,"4b8d2b450a55155f759814e9ddd32d30b55b5e5375bd8806a2e5b756f93f0cc8");
        assert.notEqual(result.effective_module_sha256,result.base_module_sha256);
      }else assert.equal(result.effective_module_sha256,result.base_module_sha256);
      assert.equal(result.toolchain_verified,true);assert.equal(result.cleanup.guest_stop,"stopped");
      assert(result.compile_units.every(u=>u.state==="compiled"&&u.exit_code===0&&/^[a-f0-9]{64}$/.test(u.sha256)));
      assert(result.test_binaries.every(t=>t.link_state==="linked"&&t.link_exit_code===0&&/^[a-f0-9]{64}$/.test(t.sha256)));
      assert.equal(result.output_truncated,false);
      if(r.mode==="starter"){
        assert.equal(e.state,"failed");assert.equal(result.error_code,"TEST_EXIT");assert.equal(result.exit_code,1);
        assert.equal(result.checks.filter(c=>c.state==="failed").length,4);
        assert.equal(result.checks.filter(c=>c.state==="passed").length,1);
      }else{
        assert.equal(e.state,"succeeded");assert.equal(result.reason,"accepted");assert.equal(result.exit_code,0);
        assert(result.checks.every(c=>c.state==="passed"));
        if(r.id==="stage01"){
          assert.equal(result.compile_units.length,3);
          assert.equal(result.test_binaries.length,1);
          assert(result.test_binaries.every(t=>t.test_state==="passed"&&t.test_exit_code===0));
          assert.equal(result.checks.length,2);
        }
        if(r.id==="stage05"){
          assert.equal(result.compile_units.length,21);
          assert.equal(result.test_binaries.length,7);
          assert(result.test_binaries.every(t=>t.test_state==="passed"&&t.test_exit_code===0));
          assert.equal(result.checks.length,47);
          assert.deepEqual(result.checks.map(c=>c.name).sort(),[...b.checks].sort());
          assert(result.checks.some(c=>c.name.endsWith("/wal::TestRestartAfterProcessExit")&&c.state==="passed"));
          assert(result.checks.some(c=>c.name.endsWith("/wal::TestCrashEveryByteThenAppend")&&c.state==="passed"));
          assert(result.checks.some(c=>c.name.endsWith("/table::TestCRUDAndRestart")&&c.state==="passed"));
        }
      }
    }
  }
  assert.equal(errors.length,0,errors.join("; "));assert.equal(external.length,0);
  assert(rejected.every(p=>p==="/favicon.ico"),JSON.stringify(rejected));
  if(stage05Product){
    assert.equal(records.length,5);
    const [first,unregistered,tampered,cancelled,rerun]=records;
    assert.deepEqual(records.map(r=>r.terminal.state),["succeeded","failed","failed","cancelled","succeeded"]);
    assert.equal(new Set(records.map(r=>r.terminal.run_id)).size,5);
    assert.equal(first.terminal.result.effective_module_sha256,rerun.terminal.result.effective_module_sha256);
    assert.deepEqual(first.terminal.result.compile_units,rerun.terminal.result.compile_units);
    assert.deepEqual(first.terminal.result.test_binaries,rerun.terminal.result.test_binaries);
    assert.equal(unregistered.terminal.result.error_code,"RESULT_INVALID");
    assert.equal(tampered.terminal.result.error_code,"ARTIFACT_DIGEST");
    assert.equal(cancelled.terminal.result.error_code,"ABORTED");
    console.log(JSON.stringify({status:"G5_STAGE05_REGISTERED_PRODUCT_GUEST_PASS",cases:records.length,
      chromium:browser.version(),node:process.version,sdk_files_verified:Object.keys(sdk.vendor_files).length,
      product_registry_entries:productEntries.length,stage05_registered:true,stage05_product_worker:true,stage05_unregistered_alias_rejected:true,registration:"COMPILED_CANDIDATE",publication:"NOT_AUTHORIZED"}));
  }else{
  assert(records.some(r=>r.mode==="product-stage01"&&r.terminal.state==="succeeded"));
  assert(records.some(r=>r.mode==="product-stage01-rerun"&&r.terminal.state==="succeeded"));
  assert(records.some(r=>r.mode==="product-unregistered-stage01"&&r.terminal.result.error_code==="RESULT_INVALID"));
  console.log(JSON.stringify({status:"G5_STAGE01_REGISTERED_PRODUCT_GUEST_PASS",cases:records.length,
    chromium:browser.version(),node:process.version,sdk_files_verified:Object.keys(sdk.vendor_files).length,
    product_registry_entries:productEntries.length,stage01_registered:true,stage01_product_worker:true,
    stage01_unregistered_alias_rejected:true,publication:"NOT_AUTHORIZED"}));
  }
}finally{try{await browser?.close()}finally{server.closeAllConnections();await new Promise(r=>server.close(r))}}
