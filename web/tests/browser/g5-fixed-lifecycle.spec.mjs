// G5.2/G5.4: exercise reviewed fixed modules through the actual product.
// Faults affect only real browser resource delivery or the normal Cancel
// button. The fixed artifact, source, toolchain and Guest remain unchanged.
import {test,expect} from "@playwright/test";
import {readFile} from "node:fs/promises";
import entries from "../../src/runtime/catalog.generated.mjs";
import {validateEventShape,verifyBinding,verifyArtifact} from "../../../runner/contract/validation.mjs";

// Use one lifecycle matrix for both reviewed fixed modules. Keep their
// distinct compile graph sizes and exact identities as explicit assertions.
for(const spec of [
  {experiment:"g3-real-module-reference",label:"fixed multi-package",units:7,targets:2,checks:5},
  {experiment:"go-sqldb-stage05",label:"fixed Stage 05",units:21,targets:7,checks:47},
  {experiment:"go-sample-summary",revision:"v2",label:"fixed sample summary",units:6,targets:2,checks:2}
]){
const entry=entries.find(({binding:b})=>b.experiment===spec.experiment&&b.revision===(spec.revision??"candidate-20261209"));
if(!entry||entry.editor!==null||entry.binding.editable_files.length!==0)throw Error("Fixed reviewed module must be registered without an editor");
const {binding}=entry;
const prefix="/runner-v2/"+binding.manifest_sha256+"/";
const root=new URL("../../public"+prefix,import.meta.url);
const manifest=await readFile(new URL("manifest.json",root));
const candidate=await verifyBinding(new Uint8Array(manifest),binding);
const chunks=await Promise.all(candidate.manifest.artifact.chunks.map(async d=>({
  index:d.index,data:new Uint8Array(await readFile(new URL("part-"+String(d.index).padStart(2,"0")+".bin",root)))
})));
const verified=await verifyArtifact(candidate,chunks);
const digest=/^[a-f0-9]{64}$/;

async function ready(page){
  await page.goto("/#home/"+binding.manifest_sha256);
  await expect(page.locator("#run")).toBeEnabled();
  await expect(page.locator("#experiment-select")).toHaveValue(binding.manifest_sha256);
  await expect(page.locator("#editor-panel")).toBeHidden();
  await expect(page.locator("#source")).toBeDisabled();
  await expect(page.locator("#run-edited")).toBeDisabled();
  expect(await page.evaluate(()=>crossOriginIsolated)).toBe(true);
}
function track(page){
  const workers=[],requests=[];
  page.on("worker",worker=>workers.push(worker.url()));
  page.on("request",request=>requests.push(new URL(request.url()).pathname));
  return {workers,requests};
}
async function start(page,deadline=120000){
  await page.locator("#timeout").fill(String(deadline));
  await page.locator("#run").click();
}
async function terminal(page,state){
  await expect(page.locator("#console-state")).toHaveText(state,{timeout:125000});
  const event=JSON.parse(await page.locator("#result").textContent());
  validateEventShape(event);
  expect(event.state).toBe(state);
  expect(event.experiment).toBe(binding.experiment);
  expect(event.revision).toBe(binding.revision);
  const r=event.result;
  expect(r.compile_units.map(u=>u.id)).toEqual(binding.units);
  expect(r.test_binaries.map(t=>t.package)).toEqual(binding.targets);
  expect(r.checks.map(c=>c.name)).toEqual(binding.checks);
  expect(r.cleanup.worker_terminate).toBe("called");
  expect(r.resource_measurements.guest_memory_budget_mib).toBe(768);
  expect(r.resource_measurements.cpus).toBe(1);
  await expect.poll(()=>page.workers().length).toBe(0);
  await expect(page.locator("#console-run")).toBeEnabled();
  return event;
}
function noGuest(event,code){
  const r=event.result;
  expect(r.error_code).toBe(code);
  expect(r.exit_code).toBeNull();
  expect(r.toolchain_verified).toBe(false);
  expect(r.cleanup).toEqual({guest_stop:"not_started",worker_terminate:"called"});
  expect(r.effective_module_sha256).toBeUndefined();
  expect(r.compile_units.every(u=>u.state==="not_run")).toBe(true);
  expect(r.test_binaries.every(t=>t.link_state==="not_run"&&t.test_state==="not_run")).toBe(true);
  expect(r.checks.every(c=>c.state==="not_run")).toBe(true);
}
function accepted(event){
  const r=event.result;
  expect(r.reason).toBe("accepted");
  expect(r.exit_code).toBe(0);
  expect(r.toolchain_verified).toBe(true);
  expect(r.manifest_sha256).toBe(binding.manifest_sha256);
  expect(r.artifact_sha256).toBe(verified.artifactSha256);
  expect(r.base_module_sha256).toBe(verified.baseModuleSha256);
  expect(r.effective_module_sha256).toBe(verified.baseModuleSha256);
  expect(r.compile_units).toHaveLength(spec.units);
  expect(r.compile_units.every(u=>u.state==="compiled"&&u.exit_code===0&&digest.test(u.sha256))).toBe(true);
  expect(r.test_binaries).toHaveLength(spec.targets);
  expect(r.test_binaries.every(t=>t.link_state==="linked"&&t.link_exit_code===0&&t.test_state==="passed"&&t.test_exit_code===0&&digest.test(t.sha256))).toBe(true);
  expect(r.checks).toHaveLength(spec.checks);
  expect(r.checks.every(c=>c.state==="passed")).toBe(true);
  expect(r.output_truncated).toBe(false);
  expect(r.resource_measurements.output_bytes).toBe(new TextEncoder().encode(r.output).byteLength);
  expect(r.resource_measurements.output_bytes).toBeGreaterThan(0);
  expect(r.resource_measurements.output_bytes).toBeLessThanOrEqual(65536);
  expect(r.cleanup).toEqual({guest_stop:"stopped",worker_terminate:"called"});
}
async function retry(page){
  await page.getByRole("button",{name:"Personal",exact:true}).click();
  await expect(page.locator("#run")).toBeEnabled();
  await expect(page.locator("#experiment-select")).toHaveValue(binding.manifest_sha256);
  await start(page);
  const event=await terminal(page,"succeeded");
  accepted(event);
  return event;
}
async function exportCurrent(page){
  const download=page.waitForEvent("download");
  await page.locator("#export-data").click();
  const file=await download;
  return JSON.parse(await readFile(await file.path(),"utf8"));
}
async function verifyHistory(page,events){
  await page.getByRole("button",{name:"Personal",exact:true}).click();
  await expect(page.locator("#storage-status")).toHaveText("Local workspace saved.");
  const saved=await exportCurrent(page);
  expect(saved.experiment).toBe(binding.experiment);
  expect(saved.revision).toBe(binding.revision);
  expect(saved.manifest_sha256).toBe(binding.manifest_sha256);
  expect(saved.edit).toBeNull();
  expect(saved.history).toEqual(events);
  await page.reload();
  await expect(page.locator("#run")).toBeEnabled();
  await expect(page.locator("#console-state")).toHaveText("idle");
  expect(page.workers()).toHaveLength(0);
  expect((await exportCurrent(page)).history).toEqual(events);
}
function observe(trace,count){
  expect(trace.workers).toHaveLength(count);
  expect(new Set(trace.workers).size).toBe(1);
  expect(trace.workers[0]).toMatch(/\/assets\/worker-v2-[^/]+\.js$/);
  expect(trace.requests).toContain(prefix+"manifest.json");
  expect(trace.requests.some(p=>p.startsWith(prefix)&&(p.endsWith("starter.go.txt")||p.endsWith("solution.go.txt")))).toBe(false);
}
function summary(e){
  const r=e.result;
  return {run_id:e.run_id,state:e.state,error:r.error_code??null,exit:r.exit_code,duration_ms:r.duration_ms,
    manifest:r.manifest_sha256??null,artifact:r.artifact_sha256??null,effective:r.effective_module_sha256??null,
    units:r.compile_units.map(u=>u.state),targets:r.test_binaries.map(t=>[t.link_state,t.test_state]),
    checks:r.checks.map(c=>c.state),output_bytes:r.resource_measurements.output_bytes,cleanup:r.cleanup};
}
function evidence(name,events,trace,browser){
  expect(new Set(events.map(e=>e.run_id)).size).toBe(events.length);
  console.log("G5_FIXED_LIFECYCLE_PASS",JSON.stringify({case:name,chromium:browser.version(),
    registered_manifest:binding.manifest_sha256,artifact:verified.artifactSha256,base:verified.baseModuleSha256,
    runs:events.map(summary),workers:trace.workers.length,workspace_history_reloaded:true,source_unchanged:true}));
}

test(spec.label+" cancels during actual Guest compile and reruns",async({page,browser})=>{
  test.setTimeout(300000);
  const trace=track(page);
  await ready(page);
  // Observe the actual Host phase emitted only after vm.spawn returns.
  // Click the normal product button from a MutationObserver to avoid a
  // race with fast compile stages on a faster CI host.
  await page.evaluate(()=>{
    const state=document.querySelector("#state");
    window.__fixedCancelPhase=null;
    const observer=new MutationObserver(()=>{
      if(state.dataset.phase==="compile"){
        observer.disconnect();
        window.__fixedCancelPhase=state.dataset.phase;
        document.querySelector("#console-cancel").click();
      }
    });
    observer.observe(state,{attributes:true,attributeFilter:["data-phase"]});
  });
  await start(page);
  const cancelled=await terminal(page,"cancelled");
  expect(await page.evaluate(()=>window.__fixedCancelPhase)).toBe("compile");
  const r=cancelled.result;
  expect(r.error_code).toBe("ABORTED");
  expect(r.exit_code).toBeNull();
  expect(r.manifest_sha256).toBe(binding.manifest_sha256);
  expect(r.artifact_sha256).toBe(verified.artifactSha256);
  expect(r.effective_module_sha256).toBe(verified.baseModuleSha256);
  expect(r.toolchain_verified).toBe(true);
  expect(r.cleanup).toEqual({guest_stop:"unconfirmed",worker_terminate:"called"});
  expect(r.compile_units.some(u=>u.state==="interrupted")).toBe(true);
  expect(r.test_binaries.every(t=>t.link_state==="not_run"&&t.test_state==="not_run")).toBe(true);
  expect(r.checks.every(c=>c.state==="not_run")).toBe(true);
  const rerun=await retry(page);
  await verifyHistory(page,[rerun,cancelled]);
  observe(trace,2);
  evidence("compile_cancel_rerun",[cancelled,rerun],trace,browser);
});

test(spec.label+" loading deadline refuses Guest and allows rerun",async({page,context,browser})=>{
  test.setTimeout(300000);
  const trace=track(page);
  let entered=0,release,settled;
  const held=new Promise(resolve=>{release=resolve});
  const routed=new Promise(resolve=>{settled=resolve});
  const pattern="**"+prefix+"manifest.json";
  const handler=async route=>{
    entered++;
    try{await held;await route.abort().catch(()=>{})}
    finally{settled()}
  };
  await context.route(pattern,handler);
  let expired;
  try{
    await ready(page);
    await start(page,1000);
    expired=await terminal(page,"timeout");
    expect(entered).toBe(1);
    noGuest(expired,"DEADLINE");
    expect(expired.result.duration_ms).toBeGreaterThanOrEqual(1000);
  }finally{
    release();
    if(entered)await routed;
    await context.unroute(pattern,handler);
  }
  const rerun=await retry(page);
  await verifyHistory(page,[rerun,expired]);
  observe(trace,2);
  evidence("loading_deadline_rerun",[expired,rerun],trace,browser);
});

test(spec.label+" rejects missing and damaged resources then reruns",async({page,context,browser})=>{
  test.setTimeout(300000);
  const trace=track(page);
  const manifestPath="**"+prefix+"manifest.json";
  const chunkPath="**"+prefix+"part-00.bin";
  const missingHandler=route=>route.fulfill({status:404,body:"missing"});
  await context.route(manifestPath,missingHandler);
  let missing;
  try{
    await ready(page);await start(page);
    missing=await terminal(page,"failed");
    noGuest(missing,"MANIFEST_UNAVAILABLE");
  }finally{await context.unroute(manifestPath,missingHandler)}
  const broken=Buffer.from(chunks[0].data);broken[0]^=1;
  const badHandler=route=>route.fulfill({body:broken,contentType:"application/octet-stream"});
  await context.route(chunkPath,badHandler);
  let damaged;
  try{
    await page.getByRole("button",{name:"Personal",exact:true}).click();
    await start(page);
    damaged=await terminal(page,"failed");
    noGuest(damaged,"ARTIFACT_DIGEST");
    expect(damaged.result.manifest_sha256).toBe(binding.manifest_sha256);
    expect(damaged.result.artifact_sha256).toBeUndefined();
  }finally{await context.unroute(chunkPath,badHandler)}
  const rerun=await retry(page);
  await verifyHistory(page,[rerun,damaged,missing]);
  observe(trace,3);
  evidence("resource_failure_rerun",[missing,damaged,rerun],trace,browser);
});

}
