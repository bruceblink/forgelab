// Test-only loopback probe of a fixed G3 candidate; never serves the active application.
import {createServer} from "node:http";
import {readFileSync,lstatSync} from "node:fs";
import {createHash} from "node:crypto";
import {once} from "node:events";
import {resolve,join} from "node:path";
import {pathToFileURL} from "node:url";
const check=(ok,detail)=>{if(!ok)throw Error(detail)};
const sha=b=>createHash("sha256").update(b).digest("hex");
const repo=new URL("../../",import.meta.url);
const read=name=>readFileSync(new URL(name,repo));
const fixed=JSON.parse(read("docs/audits/g3-module-bundle-20261209.json")).bundles.errgroup;
const catalog=JSON.parse(read("docs/audits/source-provenance-unkernel-v0.3.0-261129-61519ce-20261201.json")).unkernel;
const lock=JSON.parse(read("runner/platform-environment.lock.json")),runtime=lock.runtime;
check(process.version==="v"+lock.build.node_version,"wrong Node version");
check(process.argv.length===4,"usage: node web/tests/g4-guest-input-reference.mjs CANDIDATE SDK_DIRECTORY");
const [candidateRoot,sdkRoot]=process.argv.slice(2).map(p=>resolve(p));
const resources=new Map(),add=(path,body,type)=>resources.set(path,{body,type});
function regular(root,name,cap){
 const path=join(root,name),st=lstatSync(path);
 check(st.isFile()&&st.size<=cap,"invalid reference file: "+name);
 const b=readFileSync(path);check(b.length===st.size,"reference file size drift: "+name);return b;
}
const manifest=regular(candidateRoot,"manifest.json",262144);
check(sha(manifest)===fixed.manifest_sha256,"wrong fixed G3 manifest");
const m=JSON.parse(manifest);
check(m.artifact.sha256===fixed.artifact_sha256&&m.experiment==="go-errgroup-cancellation"
 &&m.limits.memory_mib===runtime.memory_mib&&m.limits.cpus===runtime.cpus,"wrong fixed G3 candidate");
add("/candidate/manifest.json",manifest,"application/json");
add("/candidate/registry.json",regular(candidateRoot,"registry.json",262144),"application/json");
for(const c of m.artifact.chunks){
 const name="part-"+String(c.index).padStart(2,"0")+".bin";
 const data=regular(candidateRoot,name,runtime.chunk_bytes_max);
 check(data.length===c.bytes&&sha(data)===c.sha256,"fixed candidate chunk mismatch");
 add("/candidate/"+name,data,"application/octet-stream");
}
for(const [name,row] of Object.entries(catalog.vendor_files)){
 const b=regular(sdkRoot,name,25*1024*1024);
 check(b.length===row.bytes&&sha(b)===row.sha256,"SDK catalog mismatch: "+name);
 if(name.endsWith(".mjs")||name.endsWith(".wasm"))add("/vendor/unkernel/"+name,b,name.endsWith(".wasm")?"application/wasm":"text/javascript");
}
check(sha(resources.get("/vendor/unkernel/unkernel.wasm").body)===runtime.kernel_sha256,"frozen kernel mismatch");
for(const name of ["validation.mjs","schema/manifest.schema.json","schema/request.schema.json","schema/event.schema.json","schema/error-map.json"])
 add("/contract/"+name,read("runner/contract/"+name),name.endsWith(".json")?"application/json":"text/javascript");
add("/",Buffer.from("<!doctype html><title>G4 developer reference probe</title>"),"text/html");
add("/probe.mjs",read("web/tests/g4-guest-input-reference.worker.mjs"),"text/javascript");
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
 check(browser.version()===lock.build.chromium_version,"wrong Chromium version");
 const page=await browser.newPage(),errors=[],external=[];
 const origin="http://127.0.0.1:"+server.address().port;
 await page.route("**/*",route=>{
  if(new URL(route.request().url()).origin!==origin){external.push(route.request().url());return route.abort()}
  return route.continue();
 });
 page.on("pageerror",error=>errors.push(String(error)));
 await page.goto(origin+"/");
 const report=await page.evaluate(expected=>new Promise((resolve,reject)=>{
  const worker=new Worker("/probe.mjs",{type:"module"});
  const timer=setTimeout(()=>{worker.terminate();reject(Error("probe deadline"))},120000);
  const done=()=>{clearTimeout(timer);worker.terminate()};
  worker.onmessage=e=>{done();resolve({...e.data,worker_terminate_called:true})};
  worker.onerror=e=>{done();reject(Error(e.message))};
  worker.postMessage(expected);
 }),{manifest:fixed.manifest_sha256,artifact:fixed.artifact_sha256,base:fixed.base_module_sha256,kernel:runtime.kernel_sha256});
 console.log(JSON.stringify({...report,chromium:browser.version(),node:process.version,
 external_requests:external.length,rejected_requests:rejected.filter(x=>x!=="/favicon.ico").length,
 page_errors:errors.length,sdk_files_verified:Object.keys(catalog.vendor_files).length}));
 check(report.status==="GUEST_INPUT_AND_LEAF_COMPILE_PASS"&&report.guest_stop==="CONFIRMED"
  &&external.length===0&&errors.length===0&&rejected.every(x=>x==="/favicon.ico"),"G4 reference probe failed");
}finally{try{await browser?.close()}finally{server.closeAllConnections();await new Promise(r=>server.close(r))}}
