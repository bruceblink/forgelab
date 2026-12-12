// Test-only private dual-candidate product build. Uses the actual product
// entry, workspace storage, compiled catalog, Supervisor and Guest Worker.
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile,mkdtemp,mkdir,cp,rm,symlink} from "node:fs/promises";
import {join,resolve,extname} from "node:path";
import {tmpdir} from "node:os";
import {fileURLToPath,pathToFileURL} from "node:url";
import {createRequire} from "node:module";
import {execFileSync} from "node:child_process";
import {createServer} from "node:http";
import {stageReviewedAssetSet} from "../stage-runner-assets.mjs";
import {verifyStaticSite} from "../verify-static-site.mjs";
import {createAssetCatalog} from "../../web/src/runtime/asset-catalog.mjs";
import {createWorkspaceSelection} from "../../web/src/runtime/workspace-selection.mjs";
import {validateEventShape} from "../../runner/contract/validation.mjs";
import compiled from "../../web/src/runtime/catalog.generated.mjs";

const repo=fileURLToPath(new URL("../../",import.meta.url));
const require=createRequire(new URL("../../web/package.json",import.meta.url));
const {chromium}=require("playwright");
const {expect}=require("@playwright/test");

test("G5.2 actual private two-candidate product workspace isolation",{timeout:300000},async t=>{
  assert(process.env.FORGELAB_G4_CORPUS,"FORGELAB_G4_CORPUS must name the real built corpus");
  const tmp=await mkdtemp(join(tmpdir(),"fl-g5-workspace-"));
  t.after(()=>rm(tmp,{recursive:true,force:true}));
  const staged=join(tmp,"stage"),web=join(tmp,"web"),contract=join(tmp,"runner/contract");
  await stageReviewedAssetSet(resolve(process.env.FORGELAB_G4_CORPUS),staged,["errgroup-v2","real-module"]);
  const catalog=(await import(pathToFileURL(join(staged,"catalog.generated.mjs")).href)).default;
  assert.equal(compiled.length,1);assert.deepEqual(catalog[0],compiled[0]);
  const [editable,fixed]=catalog.map(e=>e.binding);
  assert.equal(fixed.editable_files.length,0);assert.equal(catalog[1].editor,null);
  const registry=createAssetCatalog(catalog).registry,selection=createWorkspaceSelection(registry);
  const [a,b]=registry;
  const keys=[selection.keysFor(a),selection.keysFor(b)];
  assert.notEqual(keys[0].primary,keys[1].primary);
  assert.equal(selection.route("").binding,a);
  assert.equal(selection.route(selection.hashFor("console",b)).binding,b);
  assert.deepEqual(selection.requestFor(b,"fixed-test",120000,undefined).edits,[]);
  assert.throws(()=>selection.requestFor(b,"fixed-test",120000,"package report"),/does not allow source edits/);
  assert.throws(()=>selection.requestFor({...b},"forged-binding",120000,undefined),/Untrusted workspace binding/);
  assert.throws(()=>selection.route("#home/"+"f".repeat(64)),/not registered/);
  assert.throws(()=>createWorkspaceSelection([a,{...b,manifest_sha256:a.manifest_sha256}]),/duplicate/);

  await mkdir(web,{recursive:true});await mkdir(contract,{recursive:true});
  for(const name of ["src","public","index.html","package.json","tsconfig.json","vite.config.ts"]){
    await cp(join(repo,"web",name),join(web,name),{recursive:true});
  }
  await cp(join(repo,"runner/contract/validation.mjs"),join(contract,"validation.mjs"));
  await cp(join(repo,"runner/contract/schema"),join(contract,"schema"),{recursive:true});
  await cp(join(staged,"catalog.generated.mjs"),join(web,"src/runtime/catalog.generated.mjs"));
  await rm(join(web,"public/runner-v2"),{recursive:true});
  await cp(join(staged,"public/runner-v2"),join(web,"public/runner-v2"),{recursive:true});
  await symlink(join(repo,"web/node_modules"),join(web,"node_modules"),"dir");
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith("VITE_")));
  execFileSync(process.execPath,[join(repo,"web/node_modules/typescript/bin/tsc"),"--noEmit"],{cwd:web,env,stdio:"pipe"});
  execFileSync(process.execPath,[join(repo,"web/node_modules/vite/bin/vite.js"),"build"],{cwd:web,env,stdio:"pipe"});
  const dist=join(web,"dist");
  // Notices are for the identical unchanged dependency/SDK set.
  await cp(join(repo,"web/dist/THIRD-PARTY-BROWSER.md"),join(dist,"THIRD-PARTY-BROWSER.md"));
  const inv=await verifyStaticSite(dist,catalog);
  assert.equal(inv.runners.length,2);
  const allowed=new Set(inv.files.map(f=>f.path));
  const mime={".html":"text/html",".js":"text/javascript",".mjs":"text/javascript",".wasm":"application/wasm",".json":"application/json",".css":"text/css",".png":"image/png",".txt":"text/plain",".md":"text/plain"};
  const requests=[];
  const server=createServer(async(req,res)=>{
    try{
      const path=new URL(req.url,"http://127.0.0.1").pathname;
      requests.push(path);
      const file=path==="/"?"index.html":path.slice(1);
      if(!allowed.has(file)){res.writeHead(404);res.end();return}
      const body=await readFile(join(dist,file));
      res.writeHead(200,{"Content-Type":mime[extname(file)]??"application/octet-stream","Content-Length":body.length,
        "Cache-Control":"no-store","Cross-Origin-Opener-Policy":"same-origin","Cross-Origin-Embedder-Policy":"require-corp"});
      res.end(body);
    }catch{res.writeHead(500);res.end()}
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  let browser;
  try{
    browser=await chromium.launch({executablePath:chromium.executablePath(),args:["--disable-dev-shm-usage"]});
    const context=await browser.newContext({acceptDownloads:true});
    const origin="http://127.0.0.1:"+server.address().port;
    // Prevent this private test from calling a live service.
    await context.route("**/*",route=>route.request().url().startsWith(origin+"/")?route.continue():route.abort());
    const page=await context.newPage();
    const created=[];page.on("worker",w=>created.push(w.url()));
    const ready=async()=>{await expect(page.locator("#run")).toBeEnabled({timeout:30000});};
    const select=async(digest)=>{
      await page.locator("#experiment-select").selectOption(digest);
      await expect(page.locator("#experiment-select")).toHaveValue(digest);
      await ready();
      await expect(page.locator("#console-state")).toHaveText("idle");
    };
    const home=async()=>{await page.getByRole("button",{name:"Personal",exact:true}).click();await ready()};
    const exported=async()=>{
      const download=page.waitForEvent("download");
      await page.locator("#export-data").click();
      return JSON.parse(await readFile(await (await download).path(),"utf8"));
    };
    const importData=async(data)=>{
      await page.locator("#import-data").setInputFiles({name:"workspace.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data))});
      await ready();
    };
    const readPrimary=()=>page.evaluate(async keys=>{
      const db=await new Promise((resolve,reject)=>{const r=indexedDB.open("forgelab",1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
      try{
        const store=db.transaction("workspace","readonly").objectStore("workspace");
        return await Promise.all(keys.map(key=>new Promise((resolve,reject)=>{const r=store.get(key.primary);r.onsuccess=()=>resolve(r.result??null);r.onerror=()=>reject(r.error)})));
      }finally{db.close()}
    },keys);
    await page.goto(origin+"/");await ready();
    assert.equal(await page.evaluate(()=>crossOriginIsolated),true);
    assert.equal(await page.locator("#experiment-select option").count(),2);
    const starter=await readFile(join(staged,"public/runner-v2",editable.manifest_sha256,"starter.go.txt"),"utf8");
    const edit=starter+"\n// G5 isolated saved draft.\n";
    const first={schema_version:2,experiment:editable.experiment,revision:editable.revision,manifest_sha256:editable.manifest_sha256,
      edit:{path:editable.editable_files[0],source:edit},activities:[],history:[]};
    await importData(first);
    await expect(page.locator("#source")).toHaveValue(edit);
    await expect(page.locator("#storage-status")).toContainText("Draft imported");

    // Exercise the actual failed-save switch path. It must not navigate.
    await page.evaluate(()=>{
      const open=indexedDB.open,write=Storage.prototype.setItem;
      window.__workspaceTestRestore=()=>{indexedDB.open=open;Storage.prototype.setItem=write};
      indexedDB.open=function(){throw new DOMException("injected unavailable IndexedDB","SecurityError")};
      Storage.prototype.setItem=function(){throw new DOMException("injected unavailable fallback","QuotaExceededError")};
    });
    await page.locator("#experiment-select").selectOption(fixed.manifest_sha256);
    await expect(page.locator("#storage-status")).toContainText("Local workspace save failed.");
    await expect(page.locator("#experiment-select")).toHaveValue(editable.manifest_sha256);
    await expect(page.locator("#source")).toHaveValue(edit);
    assert.equal(new URL(page.url()).hash,"#home");
    await page.evaluate(()=>window.__workspaceTestRestore());
    // Save at the switch boundary, then restore independently after a reload.
    await select(fixed.manifest_sha256);
    await expect(page.locator("#resume-title")).toHaveText("Independent Go multi-package module");
    assert.equal(new URL(page.url()).hash,"#home/"+fixed.manifest_sha256);
    await expect(page.locator("#editor-panel")).toBeHidden();
    await expect(page.locator("#source")).toBeDisabled();
    await expect(page.locator("#run-edited")).toBeDisabled();
    assert.equal((await exported()).edit,null);
    assert.equal((await readPrimary())[0].edit.source,edit);
    await importData(first);
    await expect(page.locator("#storage-status")).toContainText("Workspace identity mismatch");
    await importData({...first,experiment:fixed.experiment,revision:fixed.revision,manifest_sha256:fixed.manifest_sha256});
    await expect(page.locator("#storage-status")).toContainText("Workspace identity mismatch");
    assert.equal((await exported()).edit,null);

    // Execute one actual fixed module through the built product Worker.
    await page.locator("#timeout").fill("120000");
    const running=page.waitForEvent("worker");
    await page.locator("#run").click();
    await running;
    await expect(page.locator("#console-experiment-select")).toBeDisabled();
    await expect(page.locator("#console-source")).toBeDisabled();
    assert.equal(new URL(page.url()).hash,"#console/"+fixed.manifest_sha256);
    // Direct fragment navigation must not change a running document's identity.
    await page.evaluate(()=>{location.hash="#home"});
    await expect.poll(()=>new URL(page.url()).hash).toBe("#console/"+fixed.manifest_sha256);
    await expect(page.locator("#console-experiment-select")).toBeDisabled();
    await expect(page.locator("#console-state")).toHaveText("succeeded",{timeout:125000});
    await expect(page.locator("#console-run")).toBeEnabled({timeout:30000});
    const event=JSON.parse(await page.locator("#result").textContent());
    validateEventShape(event);
    const result=event.result;
    assert.equal(event.experiment,fixed.experiment);assert.equal(event.revision,fixed.revision);
    assert.equal(result.manifest_sha256,fixed.manifest_sha256);
    assert.equal(result.base_module_sha256,inv.runners[1].base_module_sha256);
    assert.equal(result.effective_module_sha256,result.base_module_sha256);
    assert.equal(result.artifact_sha256,inv.runners[1].artifact_sha256);
    assert.equal(result.reason,"accepted");assert.equal(result.exit_code,0);assert.equal(result.toolchain_verified,true);
    assert.equal(result.compile_units.length,7);assert(result.compile_units.every(u=>u.state==="compiled"&&u.exit_code===0));
    assert.equal(result.test_binaries.length,2);assert(result.test_binaries.every(v=>v.link_state==="linked"&&v.test_exit_code===0));
    assert.equal(result.checks.length,5);assert(result.checks.every(c=>c.state==="passed"));
    assert.deepEqual(result.cleanup,{guest_stop:"stopped",worker_terminate:"called"});
    await expect.poll(()=>page.workers().length).toBe(0);
    await home();
    const fixedSaved=await exported();
    assert.equal(fixedSaved.edit,null);assert.deepEqual(fixedSaved.history,[event]);
    await page.reload();await ready();
    assert.equal(new URL(page.url()).hash,"#home/"+fixed.manifest_sha256);
    assert.deepEqual((await exported()).history,[event]);
    // A failed fixed primary write must use only its own pending key. On
    // reload the pending draft wins over the older primary, never the other lab.
    await page.evaluate(()=>{
      indexedDB.open=function(){throw new DOMException("injected unavailable IndexedDB","SecurityError")};
    });
    const recoveryActivity={time:"test-only",title:"Fixed recovery",detail:"Separate pending draft"};
    await importData({...fixedSaved,activities:[recoveryActivity]});
    await expect(page.locator("#storage-status")).toContainText("saved to browser fallback");
    const pending=await page.evaluate(keys=>keys.map(k=>JSON.parse(localStorage.getItem(k.pending))),keys);
    assert.equal(pending[0],null);assert.equal(pending[1].manifest_sha256,fixed.manifest_sha256);
    assert.equal(pending[1].edit,null);assert.deepEqual(pending[1].activities,[recoveryActivity]);
    await page.reload();await ready();
    await expect(page.locator("#storage-status")).toContainText("Pending draft recovered.");
    assert.deepEqual((await exported()).history,[event]);
    assert.deepEqual((await exported()).activities,[recoveryActivity]);
    await select(editable.manifest_sha256);
    await expect(page.locator("#source")).toHaveValue(edit);
    assert.deepEqual((await exported()).history,[]);
    // Per-experiment reset never touches the other Manifest-keyed workspace.
    await select(fixed.manifest_sha256);
    assert.deepEqual((await exported()).history,[event]);
    await page.locator("#reset-local").click();
    await expect(page.locator("#storage-status")).toContainText("Current v2 workspace reset.");
    assert.deepEqual((await exported()).history,[]);
    const stores=await readPrimary();
    assert.equal(stores[0].edit.source,edit);assert.equal(stores[1],null);
    await select(editable.manifest_sha256);
    await expect(page.locator("#source")).toHaveValue(edit);
    const before=created.length;
    await page.evaluate(()=>{location.hash="#home/"+"f".repeat(64)});
    await expect(page.locator("#storage-status")).toContainText("Workspace identity is not registered");
    assert.equal(new URL(page.url()).hash,"#home");
    const unknown=await context.newPage();
    unknown.on("worker",w=>created.push(w.url()));
    await unknown.goto(origin+"/#home/"+"f".repeat(64));
    await expect(unknown.getByRole("alert")).toContainText("Workspace identity is not registered");
    assert.equal(await unknown.locator("#run").count(),0);assert.equal(created.length,before);
    await unknown.close();
    assert.equal(created.length,1);assert(created[0].includes("/assets/worker-v2-"));
    const fixedPrefix="/runner-v2/"+fixed.manifest_sha256+"/";
    assert(requests.includes(fixedPrefix+"manifest.json"));
    assert(!requests.some(p=>p.startsWith(fixedPrefix)&&(p.endsWith("starter.go.txt")||p.endsWith("solution.go.txt"))));
    console.log("G5_WORKSPACE_SELECTION_PASS "+JSON.stringify({chromium:browser.version(),
      scope:"private dual-candidate product build",productionRegistryUnchanged:true,registration:"NOT_RUN",
      worker:inv.worker,files:inv.file_count,bytes:inv.total_bytes,manifest:fixed.manifest_sha256,
      artifact:result.artifact_sha256,base:result.base_module_sha256,run_id:event.run_id,duration_ms:result.duration_ms,
      exit:result.exit_code,units:result.compile_units.length,targets:result.test_binaries.length,checks:result.checks.length,
      cleanup:result.cleanup,workers:created.length,storageKeys:keys.map(k=>k.primary),
      failedSaveSwitchRejected:true,crossIdentityImportRejected:true,resetIsolated:true,fallbackIsolated:true,activeHashSwitchRejected:true,unknownIdentityRejected:true}));
  }finally{
    if(browser)await browser.close();
    server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  }
});
