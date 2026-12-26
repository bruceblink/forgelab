// Actual reviewed five-candidate bytes and the production offline generator.
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile,mkdtemp,cp,rm} from "node:fs/promises";
import {join,resolve,extname} from "node:path";
import {tmpdir} from "node:os";
import {pathToFileURL} from "node:url";
import {runInNewContext} from "node:vm";
import {webcrypto} from "node:crypto";
import {createServer} from "node:http";
import {createRequire} from "node:module";
import {execFileSync} from "node:child_process";
import {stageReviewedAssetSet} from "../stage-runner-assets.mjs";
import {verifyStaticSite} from "../verify-static-site.mjs";
import {prepareOfflineSite} from "../prepare-offline-site.mjs";
import {makeManifest,digest,MAX_TOTAL} from "../offline-manifest.mjs";
import compiled from "../../web/src/runtime/catalog.generated.mjs";
import {validateEventShape} from "../../runner/contract/validation.mjs";

const template=await readFile(new URL("../../web/offline/sw.js",import.meta.url),"utf8");
// Run the actual worker's parser/digest and metadata checks, not a copy.
// This is a Node VM test of those functions, not Service Worker installation.
async function parseWorker(bytes,id=digest(bytes)){
  const context={self:{location:{origin:"http://127.0.0.1"},addEventListener(){}},
    URL,Response,TextDecoder,Uint8Array,crypto:webcrypto,response:new Response(bytes)};
  return runInNewContext(template.replace("__MANIFEST_SHA256__",id)+"\nmanifestFrom(response);",context);
}
const encode=m=>Buffer.from(JSON.stringify(m)+"\n");

test("G5.4 offline format 3 binds the full reviewed five-experiment set",async t=>{
  const corpus=process.env.FORGELAB_G4_CORPUS;
  assert(corpus,"FORGELAB_G4_CORPUS must name the real built corpus");
  const dist=resolve(process.env.FORGELAB_REFERENCE_DIST??"web/dist");
  const tmp=await mkdtemp(join(tmpdir(),"fl-g5-offline-set-"));
  t.after(()=>rm(tmp,{recursive:true,force:true}));
  const stage=join(tmp,"stage"),source=join(tmp,"source"),root=join(tmp,"dist");
  await stageReviewedAssetSet(resolve(corpus),stage,["sample-summary-v2","stage05","stage01","real-module","errgroup-v2"]);
  const catalog=(await import(pathToFileURL(join(stage,"catalog.generated.mjs")).href)).default;
  assert.deepEqual(catalog,compiled);
  assert.equal(catalog.length,5);assert.equal(catalog[1].editor,null);assert.equal(catalog[2].editor,null);assert.equal(catalog[3].editor,null);assert.equal(catalog[4].editor,null);
  // Isolated copy of the actual compiled five-candidate product; verify
  // the staged bytes are identical to its full registered catalog.
  await cp(dist,source,{recursive:true,errorOnExist:true});
  await rm(join(source,"runner-v2"),{recursive:true});
  await cp(join(stage,"public","runner-v2"),join(source,"runner-v2"),{recursive:true});
  const inv=await prepareOfflineSite(source,root);
  const packed=await makeManifest(root,inv,digest(template),catalog);
  assert.deepEqual(await readFile(join(root,"offline-manifest.json")),packed.bytes);
  assert.equal(await readFile(join(root,"offline-sw.js"),"utf8"),template.replace("__MANIFEST_SHA256__",packed.id));
  const m=packed.manifest;
  assert.equal(m.format,3);assert.equal(m.contract_version,2);
  assert.deepEqual(m.runners,inv.runners);
  assert.equal(m.runners.length,5);
  assert.equal(m.runners[1].editor,null);assert.equal(m.runners[2].editor,null);assert.equal(m.runners[3].editor,null);assert.equal(m.runners[4].editor,null);
  assert.deepEqual(m.runners.map(r=>r.manifest_sha256),catalog.map(e=>e.binding.manifest_sha256));
  assert.equal(packed.id,digest(packed.bytes));
  assert(inv.total_bytes<=MAX_TOTAL);
  const parsed=await parseWorker(packed.bytes);
  assert.equal(parsed.map.size,m.files.length);
  for(const r of m.runners){
    assert(parsed.map.has("/runner-v2/"+r.manifest_sha256+"/manifest.json"));
    for(const c of r.chunks)assert.equal(parsed.map.get("/"+c.path).sha256,c.sha256);
  }
  assert(!parsed.map.has("/runner-v2/"+m.runners[1].manifest_sha256+"/starter.go.txt"));
  assert(!parsed.map.has("/runner-v2/"+m.runners[2].manifest_sha256+"/starter.go.txt"));
  assert(!parsed.map.has("/runner-v2/"+m.runners[3].manifest_sha256+"/starter.go.txt"));
  const reordered=structuredClone(inv);reordered.files.reverse();
  assert.equal((await makeManifest(root,reordered,digest(template),catalog)).id,packed.id);

  await t.test("compiled product authority rejects subset and forged inventory",async()=>{
    await assert.rejects(verifyStaticSite(root,[compiled[0]]),/mixed runner candidate identities/);
    await assert.rejects(makeManifest(root,inv,digest(template),[compiled[0]]),/mixed runner candidate identities/);
    const forged=structuredClone(inv);forged.runners[1].artifact_sha256="0".repeat(64);
    await assert.rejects(makeManifest(root,forged,digest(template),catalog),/runner identity set differs/);
  });
  await t.test("worker rejects old format, mixed envelope, empty or duplicate identities",async()=>{
    const old=structuredClone(m);old.format=2;old.runner=old.runners[0];delete old.runners;
    await assert.rejects(parseWorker(encode(old)),/manifest schema/);
    await assert.rejects(parseWorker(encode({...m,runner:m.runners[0]})),/manifest schema/);
    await assert.rejects(parseWorker(encode({...m,runners:[]})),/runner identity set/);
    const duplicate=structuredClone(m);duplicate.runners.push(duplicate.runners[0]);
    await assert.rejects(parseWorker(encode(duplicate)),/duplicate runner identity/);
    const logical=structuredClone(m);logical.runners[1].experiment=logical.runners[0].experiment;
    logical.runners[1].revision=logical.runners[0].revision;
    await assert.rejects(parseWorker(encode(logical)),/duplicate runner identity/);
  });
  await t.test("worker rejects missing, extra, fixed editor and cross-identity asset descriptors",async()=>{
    const second=m.runners[1],base="runner-v2/"+second.manifest_sha256+"/";
    const missing=structuredClone(m);missing.files=missing.files.filter(f=>f.path!==second.chunks[0].path);
    await assert.rejects(parseWorker(encode(missing)),/chunk binding/);
    const extra=structuredClone(m);extra.files.push({path:base+"starter.go.txt",size:0,sha256:digest(Buffer.alloc(0))});
    await assert.rejects(parseWorker(encode(extra)),/mixed runner namespace/);
    const swapped=structuredClone(m);swapped.runners[1].chunks[0]=swapped.runners[0].chunks[0];
    await assert.rejects(parseWorker(encode(swapped)),/chunk binding/);
    const omitted=structuredClone(m);omitted.runners.pop();
    await assert.rejects(parseWorker(encode(omitted)),/mixed runner namespace/);
  });
  await t.test("worker rejects mixed runtime and wrong manifest digest",async()=>{
    const mixed=structuredClone(m);mixed.runners[1].toolchain.distribution_sha256="a".repeat(64);
    await assert.rejects(parseWorker(encode(mixed)),/mixed runtime identity/);
    await assert.rejects(parseWorker(packed.bytes,"0".repeat(64)),/manifest digest mismatch/);
  });
  let observed;
  await t.test("actual Chromium runs all five registered experiments offline in one verified release",{timeout:540000},async()=>{
    // Run all five actual compiled product entries from one verified
    // release cache (no network fallback).
    const allowed=new Set([...m.files.map(f=>f.path),"offline-manifest.json","offline-sw.js"]);
    const mime={".html":"text/html",".js":"text/javascript",".mjs":"text/javascript",
      ".wasm":"application/wasm",".json":"application/json",".css":"text/css",
      ".png":"image/png",".txt":"text/plain",".md":"text/plain"};
    let requests=0,networkOffline=false;
    const blockedOfflineRequests=[];
    const server=createServer(async(req,res)=>{
      try{
        requests++;
        const path=new URL(req.url,"http://127.0.0.1").pathname;
        // Context offline emulation does not necessarily disable browser-level
        // Service Worker update checks. Deny *all* server responses after
        // installation and record any attempts separately from deliveries.
        if(networkOffline){blockedOfflineRequests.push(path);req.socket.destroy();return}
        const file=path==="/"?"index.html":path.slice(1);
        let body,type;
        if(path==="/index.html"){
          res.writeHead(308,{Location:"/","Content-Length":"0"});res.end();return
        }
        if(!allowed.has(file)){res.writeHead(404);res.end();return}
        body=await readFile(join(root,file));
        type=mime[extname(file)]??"application/octet-stream";
        res.writeHead(200,{"Content-Type":type,"Content-Length":body.length,"Cache-Control":"no-store",
          "Cross-Origin-Opener-Policy":"same-origin","Cross-Origin-Embedder-Policy":"require-corp"});
        res.end(body);
      }catch{res.writeHead(500);res.end()}
    });
    await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
    const require=createRequire(new URL("../../web/package.json",import.meta.url));
    const {chromium}=require("playwright");
    const {expect}=require("@playwright/test");
    let context;
    try{
      // Match the existing HTTP offline matrix: actual full Chromium,
      // not the default headless-shell executable, and a disposable profile.
      const executablePath=chromium.executablePath();
      context=await chromium.launchPersistentContext(join(tmp,"profile"),{
        executablePath,headless:true,serviceWorkers:"allow",
        args:["--no-sandbox","--disable-dev-shm-usage","--disable-background-networking"]
      });
      const page=await context.newPage(),origin="http://127.0.0.1:"+server.address().port;
      page.on("pageerror",e=>console.log("OFFLINE_PROBE_PAGE_ERROR",String(e)));
      page.on("console",m=>{if(m.type()==="error"||m.type()==="warning")console.log("OFFLINE_PROBE_CONSOLE",m.text())});
      await page.goto(origin+"/");
      try{
        await page.waitForFunction(()=>document.documentElement.dataset.offlineState==="ready"||document.documentElement.dataset.offlineState==="error",{},{timeout:90000});
        assert.equal(await page.evaluate(()=>document.documentElement.dataset.offlineState),"ready",await page.locator("#offline-status").textContent());
        assert(await page.evaluate(()=>!!navigator.serviceWorker.controller),"missing actual controller");
      }catch(error){
        console.log("OFFLINE_PROBE_DIAGNOSTIC",JSON.stringify(await page.evaluate(async()=>({
          url:location.href,offlineState:document.documentElement.dataset.offlineState,status:document.querySelector("#offline-status")?.textContent,
          isolated:crossOriginIsolated,controller:navigator.serviceWorker.controller?.scriptURL,
          registrations:(await navigator.serviceWorker.getRegistrations()).map(r=>({scope:r.scope,active:r.active?.state,installing:r.installing?.state})),
          caches:await caches.keys(),nav:performance.getEntriesByType("navigation").map(n=>({name:n.name,workerStart:n.workerStart}))
        }))));
        throw error;
      }
      const status=await page.evaluate(()=>new Promise((resolve,reject)=>{
        const channel=new MessageChannel();
        const timer=setTimeout(()=>reject(Error("worker readiness timeout")),60000);
        channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();resolve(e.data)};
        navigator.serviceWorker.controller.postMessage({type:"forgelab-offline-status"},[channel.port2]);
      }));
      assert.deepEqual(status,{ready:true,id:packed.id,contract_version:2});
      const before=requests;
      networkOffline=true;
      await context.setOffline(true);
      const paths=m.runners.flatMap(r=>[
        {path:"runner-v2/"+r.manifest_sha256+"/manifest.json",sha256:r.manifest_sha256},
        ...r.chunks
      ]);
      const result=await page.evaluate(async paths=>{
        const hashes=[];
        for(const row of paths){
          const res=await fetch("/"+row.path);
          if(!res.ok)throw Error("offline asset unavailable "+row.path);
          const bytes=await res.arrayBuffer();
          const sha=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
          hashes.push({path:row.path,bytes:bytes.byteLength,sha256:sha});
        }
        return hashes;
      },paths);
      // Browser-level Service Worker update probes may occur during asset
      // reads too. The loopback server has denied every response since the
      // offline boundary. No application asset may reach the server.
      assert(blockedOfflineRequests.every(path=>path==="/offline-sw.js"),JSON.stringify(blockedOfflineRequests));
      assert.equal(requests-before,blockedOfflineRequests.length,"unaccounted offline requests");
      assert.equal(result.length,paths.length);
      for(const [i,row] of paths.entries()){
        assert.equal(result[i].sha256,row.sha256);
        if(row.bytes!==undefined)assert.equal(result[i].bytes,row.bytes);
      }
      const names=await page.evaluate(()=>caches.keys());
      assert.deepEqual(names.filter(n=>n.startsWith("forgelab-offline-v2-")),["forgelab-offline-v2-"+packed.id]);
      const workers=[];
      page.on("worker",w=>workers.push(w.url()));
      const ready=async()=>{
        await expect(page.locator("html")).toHaveAttribute("data-offline-state","ready",{timeout:90000});
        await expect(page.locator("#run")).toBeEnabled({timeout:90000});
        assert.equal(await page.evaluate(()=>navigator.onLine),false);
      };
      const select=async(r)=>{
        await page.locator("#experiment-select").selectOption(r.manifest_sha256);
        await expect(page.locator("#experiment-select")).toHaveValue(r.manifest_sha256);
        await ready();
        await expect(page.locator("#console-state")).toHaveText("idle");
      };
      const home=async()=>{await page.getByRole("button",{name:"Personal",exact:true}).click();await ready()};
      const terminal=async(state)=>{
        await expect(page.locator("#console-state")).toHaveText(state,{timeout:125000});
        const event=JSON.parse(await page.locator("#result").textContent());
        validateEventShape(event);
        await expect(page.locator("#console-run")).toBeEnabled({timeout:30000});
        await expect.poll(()=>page.workers().length).toBe(0);
        return event;
      };
      const accepted=(event,r,units,targets)=>{
        assert.equal(event.experiment,r.experiment);assert.equal(event.revision,r.revision);
        const value=event.result;
        assert.equal(value.manifest_sha256,r.manifest_sha256);
        assert.equal(value.artifact_sha256,r.artifact_sha256);
        assert.equal(value.base_module_sha256,r.base_module_sha256);
        assert.equal(value.exit_code,0);assert.equal(value.reason,"accepted");assert(value.toolchain_verified);
        assert.equal(value.compile_units.length,units);
        assert(value.compile_units.every(u=>u.state==="compiled"&&u.exit_code===0));
        assert.equal(value.test_binaries.length,targets);
        assert(value.test_binaries.every(v=>v.link_state==="linked"&&v.test_exit_code===0));
        assert.deepEqual(value.checks.map(c=>c.name).sort(),[...catalog.find(e=>e.binding.manifest_sha256===r.manifest_sha256).binding.checks].sort());assert(value.checks.every(c=>c.state==="passed"));
        assert.deepEqual(value.cleanup,{guest_stop:"stopped",worker_terminate:"called"});
        return {experiment:event.experiment,run_id:event.run_id,duration_ms:value.duration_ms,exit:value.exit_code,
          units,targets,checks:value.checks.length,manifest:value.manifest_sha256,
          artifact:value.artifact_sha256,base:value.base_module_sha256,effective:value.effective_module_sha256,cleanup:value.cleanup};
      };
      await ready();
      const [editable,fixed,stage01,stage05,summary]=m.runners;
      await select(fixed);
      await expect(page.locator("#editor-panel")).toBeHidden();
      await page.locator("#timeout").fill("120000");
      await page.locator("#run").click();
      const fixedRun=accepted(await terminal("succeeded"),fixed,7,2);
      assert.equal(fixedRun.effective,fixedRun.base);
      await home();await select(editable);
      await page.locator("#timeout").fill("120000");
      await page.locator('[aria-label="打开详情调试区"]').click();
      const solution=await readFile(join(root,"runner-v2",editable.manifest_sha256,"solution.go.txt"),"utf8");
      await page.locator("#console-source").fill(solution);
      await page.locator("#console-run").click();
      const editableRun=accepted(await terminal("succeeded"),editable,4,1);
      assert.notEqual(editableRun.effective,editableRun.base);
      await home();await select(stage01);
      await page.locator("#timeout").fill("120000");
      await page.locator("#run").click();
      const stage01Run=accepted(await terminal("succeeded"),stage01,3,1);
      assert.equal(stage01Run.effective,stage01Run.base);
      assert.notEqual(fixedRun.run_id,editableRun.run_id);
      assert.notEqual(stage01Run.run_id,editableRun.run_id);
      assert.notEqual(stage01Run.run_id,fixedRun.run_id);
      await home();await select(stage05);
      await page.locator("#timeout").fill("120000");
      await page.locator("#run").click();
      const stage05Run=accepted(await terminal("succeeded"),stage05,21,7);
      assert.equal(stage05Run.effective,stage05Run.base);
      assert.equal(stage05Run.checks,47);
      await home();await select(summary);
      await page.locator("#timeout").fill("120000");
      await page.locator("#run").click();
      const summaryEvent=await terminal("succeeded");
      const summaryRun=accepted(summaryEvent,summary,6,2);
      assert(summaryEvent.result.output.includes("TestFormat/extremes"));
      assert.equal(summaryRun.effective,summaryRun.base);
      assert.equal(summaryRun.checks,2);
      assert.equal(new Set([fixedRun,editableRun,stage01Run,stage05Run,summaryRun].map(r=>r.run_id)).size,5);
      assert.equal(workers.length,5);
      assert(workers.every(url=>url.endsWith("/"+m.worker)));
      // All fixed identities must fail closed on a damaged offline resource.
      const corruptions=[];
      for(const candidate of [fixed,stage01,stage05,summary]){
        await home();await select(candidate);
        const path=candidate.chunks[0].path;
        await page.evaluate(async ({name,path})=>{
          const cache=await caches.open(name),url=new URL("/"+path,location.origin);
          const old=await cache.match(url);
          if(!old)throw Error("missing expected fixed chunk");
          const bytes=new Uint8Array(await old.arrayBuffer());bytes[0]^=1;
          await cache.put(url,new Response(bytes,{status:200,headers:old.headers}));
        },{name:"forgelab-offline-v2-"+packed.id,path});
        await page.locator("#run").click();
        const rejected=await terminal("failed");
        assert.equal(rejected.experiment,candidate.experiment);
        assert.equal(rejected.result.error_code,"ARTIFACT_UNAVAILABLE");
        assert.equal(rejected.result.cleanup.guest_stop,"not_started");
        assert(rejected.result.compile_units.every(u=>u.state==="not_run"));
        assert.equal(rejected.result.cleanup.worker_terminate,"called");
        assert.equal(rejected.result.exit_code,null);
        assert(rejected.result.test_binaries.every(v=>v.link_state==="not_run"&&v.test_state==="not_run"));
        corruptions.push({experiment:candidate.experiment,error:rejected.result.error_code,
          cleanup:rejected.result.cleanup,exit:rejected.result.exit_code});
        // Restore only the test-induced byte change, and verify the original
        // digest before the next navigation. Otherwise the next page's full
        // cache-readiness check correctly rejects the already damaged release.
        if(candidate!==summary){
          await page.evaluate(async ({name,path,expected})=>{
            const cache=await caches.open(name),url=new URL("/"+path,location.origin);
            const damaged=await cache.match(url);
            if(!damaged)throw Error("missing damaged test chunk");
            const bytes=new Uint8Array(await damaged.arrayBuffer());bytes[0]^=1;
            const sha=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
            if(sha!==expected)throw Error("test restoration digest mismatch");
            await cache.put(url,new Response(bytes,{status:200,headers:damaged.headers}));
          },{name:"forgelab-offline-v2-"+packed.id,path,expected:candidate.chunks[0].sha256});
        }
      }
      assert.equal(workers.length,9);
      assert(workers.every(url=>url.endsWith("/"+m.worker)));
      // Browser-level update probes are not application asset fallback. No
      // resource bytes can be served in this interval, even to a probe.
      assert(blockedOfflineRequests.every(path=>path==="/offline-sw.js"),JSON.stringify(blockedOfflineRequests));
      assert.equal(requests-before,blockedOfflineRequests.length);
      console.log("OFFLINE_NETWORK_BOUNDARY",JSON.stringify({blocked:blockedOfflineRequests,successfulResponses:0}));
      observed={chromium:execFileSync(executablePath,["--version"],{encoding:"utf8"}).trim(),offline_assets:result.length,offline_network_requests:blockedOfflineRequests.length,offline_application_requests:0,offline_successful_responses:0,blocked_worker_update_probes:blockedOfflineRequests.length,cache:"one verified release",
        runs:[fixedRun,editableRun,stage01Run,stage05Run,summaryRun],fixed_corrupt_cache:corruptions[0],stage01_corrupt_cache:corruptions[1],stage05_corrupt_cache:corruptions[2],summary_corrupt_cache:corruptions[3],workers:workers.length};
    }finally{
      if(context)await context.close();
      await new Promise(resolve=>server.close(resolve));
    }
  });
  assert(observed,"actual browser verification did not finish");
  console.log("G5_OFFLINE_RELEASE_SET_PASS "+JSON.stringify({
    format:m.format,contract_version:m.contract_version,
    candidates:m.runners.map(r=>({experiment:r.experiment,revision:r.revision,manifest:r.manifest_sha256,
      artifact:r.artifact_sha256,base:r.base_module_sha256,editor:r.editor?.path??null,chunks:r.chunks.length})),
    files:inv.file_count,total_bytes:inv.total_bytes,manifest_sha256:packed.id,
    validation:"actual worker parser and Chromium registered Guest runs offline",browser:observed,registration:"COMPILED_CANDIDATE",guest:"FIVE_REGISTERED_OFFLINE_PASS"
  }));
});
