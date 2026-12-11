import {test,expect} from "@playwright/test";
import {readFile} from "node:fs/promises";
import entries from "../../src/runtime/catalog.generated.mjs";

const {binding,editor}=entries[0];
const prefix="/runner-v2/"+binding.manifest_sha256+"/";
const root=new URL("../../public"+prefix,import.meta.url);
const source=async name=>readFile(new URL(name+".go.txt",root),"utf8");
const terminal=async(page,state)=>{
  await expect(page.locator("#console-state")).toHaveText(state,{timeout:125000});
  const event=JSON.parse(await page.locator("#result").textContent());
  expect(event.contract_version).toBe(2);
  expect(event.experiment).toBe(binding.experiment);
  expect(event.revision).toBe(binding.revision);
  expect(event.state).toBe(state);
  return event.result;
};
const ready=async page=>{
  await page.goto("/");
  await expect(page.locator("#run")).toBeEnabled();
  expect(await page.evaluate(()=>crossOriginIsolated)).toBe(true);
};
const start=async page=>{
  await page.locator("#timeout").fill("120000");
  await page.locator("#run").click();
};
const checks=r=>r.checks.map(c=>c.name).sort();
const digest=/^[a-f0-9]{64}$/;

test("product uses one verified v2 Worker for starter and reference edit",async({page})=>{
  test.setTimeout(300000);
  const workers=[],requests=[];
  page.on("worker",w=>workers.push(w.url()));
  page.on("request",r=>requests.push(new URL(r.url()).pathname));
  await ready(page);
  const starter=await source("starter");
  expect(await page.locator("#source").inputValue()).toBe(starter);
  await start(page);
  const baseline=await terminal(page,"failed");
  expect(baseline.error_code).toBe("TEST_EXIT");
  expect(baseline.exit_code).toBe(1);
  expect(baseline.manifest_sha256).toBe(binding.manifest_sha256);
  expect(baseline.artifact_sha256).toMatch(digest);
  expect(baseline.base_module_sha256).toBe(baseline.effective_module_sha256);
  expect(baseline.toolchain_verified).toBe(true);
  expect(baseline.checks.filter(c=>c.state==="failed")).toHaveLength(4);
  expect(baseline.checks.filter(c=>c.state==="passed")).toHaveLength(1);
  expect(checks(baseline)).toEqual([...binding.checks].sort());
  expect(baseline.compile_units).toHaveLength(4);
  expect(baseline.test_binaries).toHaveLength(1);
  expect(baseline.cleanup).toEqual({guest_stop:"stopped",worker_terminate:"called"});
  await expect.poll(()=>page.workers().length).toBe(0);
  await expect(page.locator("#console-run")).toBeEnabled();
  const reference=await source("solution");
  await page.locator("#console-source").fill(reference);
  await page.locator("#console-run").click();
  const solution=await terminal(page,"succeeded");
  expect(solution.reason).toBe("accepted");
  expect(solution.exit_code).toBe(0);
  expect(solution.checks).toHaveLength(5);
  expect(solution.checks.every(c=>c.state==="passed")).toBe(true);
  expect(solution.artifact_sha256).toBe(baseline.artifact_sha256);
  expect(solution.base_module_sha256).toBe(baseline.base_module_sha256);
  expect(solution.effective_module_sha256).not.toBe(baseline.effective_module_sha256);
  expect(solution.effective_module_sha256).toMatch(digest);
  expect(solution.output_truncated).toBe(false);
  expect(solution.cleanup).toEqual({guest_stop:"stopped",worker_terminate:"called"});
  await expect.poll(()=>page.workers().length).toBe(0);
  expect(workers).toHaveLength(2);
  expect(workers.every(url=>/\/assets\/worker-v2-[^/]+\.js$/.test(url))).toBe(true);
  expect(requests.some(p=>p===prefix+"manifest.json")).toBe(true);
  expect(requests.some(p=>p.startsWith("/runtime-assets/")||p.startsWith("/go-lab/"))).toBe(false);
  console.log("PRODUCT_V2_STARTER_AND_SOLUTION_PASS",JSON.stringify({
    manifest:baseline.manifest_sha256,artifact:baseline.artifact_sha256,
    base:baseline.base_module_sha256,edited:solution.effective_module_sha256,
    workers:workers.length,starter_exit:baseline.exit_code,solution_exit:solution.exit_code
  }));
});

test("product rejects corrupted fixed bundle without starting Guest",async({page,context})=>{
  test.setTimeout(150000);
  const chunk=await readFile(new URL("part-00.bin",root));
  chunk[0]^=1;
  await context.route("**"+prefix+"part-00.bin",r=>r.fulfill({body:chunk,contentType:"application/octet-stream"}));
  await ready(page);await start(page);
  const result=await terminal(page,"failed");
  expect(result.error_code).toBe("ARTIFACT_DIGEST");
  expect(result.exit_code).toBeNull();
  expect(result.toolchain_verified).toBe(false);
  expect(result.artifact_sha256).toBeUndefined();
  expect(result.cleanup.guest_stop).toBe("not_started");
  expect(result.compile_units.every(u=>u.state==="not_run")).toBe(true);
  await expect.poll(()=>page.workers().length).toBe(0);
  console.log("PRODUCT_V2_TAMPER_REJECTED",result.error_code);
});

test("product retains legacy drafts as export-only history",async({page})=>{
  const legacySource="package legacy\n// DO NOT EXECUTE HISTORICAL DRAFT\n";
  await ready(page);
  await page.evaluate(async text=>{
    const db=await new Promise((resolve,reject)=>{
      const r=indexedDB.open("forgelab",1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)
    });
    await new Promise((resolve,reject)=>{
      const tx=db.transaction("workspace","readwrite");
      tx.objectStore("workspace").put(text,"source");
      tx.objectStore("workspace").put([{time:"old",title:"Historical run",detail:"v1 result"}],"activities");
      tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)
    });db.close();
  },legacySource);
  await page.reload();
  await expect(page.locator("#run")).toBeEnabled();
  expect(await page.locator("#source").inputValue()).toBe(await source("starter"));
  expect(await page.locator("#storage-status").textContent()).toContain("Historical workspace preserved");
  const downloadPromise=page.waitForEvent("download");
  await page.locator("#export-data").click();
  const download=await downloadPromise;
  const exported=JSON.parse(await readFile(await download.path(),"utf8"));
  expect(exported.schema_version).toBe(2);
  expect(exported.manifest_sha256).toBe(binding.manifest_sha256);
  expect(exported.edit.path).toBe(editor.path);
  expect(exported.historical.source).toBe(legacySource);
  expect(exported.history).toEqual([]);
  await page.locator("#reset-local").click();
  await expect(page.locator("#storage-status")).toHaveText("Current v2 workspace reset. Historical data preserved.");
  const retained=await page.evaluate(async ()=>{
    const db=await new Promise((resolve,reject)=>{
      const r=indexedDB.open("forgelab",1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)
    });
    try{return await new Promise((resolve,reject)=>{
      const r=db.transaction("workspace").objectStore("workspace").get("source");
      r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)
    })}finally{db.close()}
  });
  expect(retained).toBe(legacySource);
  console.log("PRODUCT_V2_LEGACY_DRAFT_ISOLATION_PASS");
});

test("product cancels an executing Guest then runs a fresh Worker on the same page",async({page})=>{
  test.setTimeout(300000);
  const workers=[];
  page.on("worker",w=>workers.push(w.url()));
  await ready(page);await start(page);
  await expect(page.locator("#state")).toHaveAttribute("data-phase","compile",{timeout:90000});
  await page.locator("#console-cancel").click();
  const cancelled=await terminal(page,"cancelled");
  expect(cancelled.error_code).toBe("ABORTED");
  expect(cancelled.cleanup.worker_terminate).toBe("called");
  expect(cancelled.compile_units.some(u=>u.state==="interrupted"||u.state==="compiled")).toBe(true);
  await expect.poll(()=>page.workers().length).toBe(0);
  await expect(page.locator("#console-run")).toBeEnabled();
  await page.locator("#console-source").fill(await source("solution"));
  await page.locator("#console-run").click();
  const rerun=await terminal(page,"succeeded");
  expect(rerun.checks.every(c=>c.state==="passed")).toBe(true);
  expect(rerun.cleanup).toEqual({guest_stop:"stopped",worker_terminate:"called"});
  await expect.poll(()=>page.workers().length).toBe(0);
  expect(workers).toHaveLength(2);
  expect(workers.every(url=>/\/assets\/worker-v2-[^/]+\.js$/.test(url))).toBe(true);
  console.log("PRODUCT_V2_CANCEL_RERUN_PASS",JSON.stringify({cancelled_guest_stop:cancelled.cleanup.guest_stop,workers:workers.length}));
});

test("product enforces a real loading deadline without a Guest",async({page,context})=>{
  test.setTimeout(60000);
  let release,entered=false;
  const held=new Promise(resolve=>{release=resolve});
  await context.route("**"+prefix+"manifest.json",async route=>{
    entered=true;
    await held;
    await route.abort().catch(()=>{});
  });
  try{
    await ready(page);
    await page.locator("#timeout").fill("1000");
    await page.locator("#run").click();
    const expired=await terminal(page,"timeout");
    expect(entered).toBe(true);
    expect(expired.error_code).toBe("DEADLINE");
    expect(expired.duration_ms).toBeGreaterThanOrEqual(1000);
    expect(expired.cleanup.guest_stop).toBe("not_started");
    expect(expired.cleanup.worker_terminate).toBe("called");
    expect(expired.compile_units.every(u=>u.state==="not_run")).toBe(true);
    await expect.poll(()=>page.workers().length).toBe(0);
    console.log("PRODUCT_V2_LOADING_DEADLINE_PASS",expired.duration_ms);
  }finally{release()}
});

// Use the actual browser's native decoder on the real product artifact.
// Delay completion of the first write only, to prove terminal/admission
// closure; never fabricate a decoder read, Guest result or test output.
test("product cancels actual artifact decoding before reopening admission",async({page})=>{
  test.setTimeout(300000);
  await page.addInitScript(()=>{
    const Native=globalThis.DecompressionStream;
    let release,entered=false,held=false;
    const gate=new Promise(resolve=>{release=resolve});
    const records=[];
    window.__g4DecoderTrace={
      status:()=>({entered,records:records.map(r=>({writes:r.writes,active:r.active,
        readerReleases:r.readerReleases,writerReleases:r.writerReleases,cancels:r.cancels,
        readableLocked:r.readable.locked,writableLocked:r.writable.locked}))}),
      release:()=>release()
    };
    globalThis.DecompressionStream=class{
      constructor(format){
        const native=new Native(format),readable=native.readable,writable=native.writable;
        const r={readable,writable,writes:0,active:0,readerReleases:0,writerReleases:0,cancels:0};
        records.push(r);
        const getReader=readable.getReader.bind(readable),getWriter=writable.getWriter.bind(writable);
        readable.getReader=(...args)=>{
          const reader=getReader(...args),cancel=reader.cancel.bind(reader),unlock=reader.releaseLock.bind(reader);
          reader.cancel=(...a)=>{r.cancels++;return cancel(...a)};
          reader.releaseLock=()=>{r.readerReleases++;return unlock()};
          return reader;
        };
        writable.getWriter=(...args)=>{
          const writer=getWriter(...args),write=writer.write.bind(writer),unlock=writer.releaseLock.bind(writer);
          writer.write=async(...a)=>{
            r.writes++;r.active++;
            try{
              const result=await write(...a);
              if(!held){held=true;entered=true;await gate}
              return result;
            }finally{r.active--}
          };
          writer.releaseLock=()=>{r.writerReleases++;return unlock()};
          return writer;
        };
        this.readable=readable;this.writable=writable;
      }
    };
  });
  const workers=[];page.on("worker",w=>workers.push(w.url()));
  await ready(page);
  await page.evaluate(()=>{
    const node=document.querySelector("#state");
    const observer=new MutationObserver(()=>{
      if(node.textContent.trim()==="running"){
        window.__g4DecoderTrace.runningObserved=performance.now();
        observer.disconnect();
      }
    });
    observer.observe(node,{childList:true,subtree:true,characterData:true});
  });
  await start(page);
  try{
    await expect.poll(()=>page.evaluate(()=>window.__g4DecoderTrace.status().entered),{timeout:30000}).toBe(true);
    const before=await page.evaluate(()=>window.__g4DecoderTrace.status().records[0]);
    expect(before.active).toBe(1);
    await page.locator("#console-cancel").click();
    await expect.poll(()=>page.workers().length).toBe(0);
    // Terminal publication and UI unlock are deferred until decoder
    // cleanup, not merely until Worker.terminate() is called.
    await expect(page.locator("#console-state")).toHaveText("running");
    await expect(page.locator("#console-run")).toBeDisabled();
    // Deliberately retain the test barrier a little longer. The native
    // decoder already has real work in flight; this is not a fake clock.
    // Record a lower bound from the observed running state to gate release.
    const elapsedLowerBound=await page.evaluate(async()=>{
      const trace=window.__g4DecoderTrace;
      if(!Number.isFinite(trace.runningObserved))throw Error("running observation missing");
      await new Promise(resolve=>setTimeout(resolve,250));
      const lower=Math.floor(performance.now()-trace.runningObserved);
      trace.release();
      return lower;
    });
    const cancelled=await terminal(page,"cancelled");
    expect(cancelled.duration_ms).toBeGreaterThanOrEqual(elapsedLowerBound-1);
    expect(cancelled.error_code).toBe("ABORTED");
    expect(cancelled.artifact_sha256).toBeUndefined();
    expect(cancelled.cleanup).toEqual({guest_stop:"not_started",worker_terminate:"called"});
    const after=await page.evaluate(()=>window.__g4DecoderTrace.status().records[0]);
    expect(after).toEqual({writes:before.writes,active:0,readerReleases:1,writerReleases:1,cancels:0,
      readableLocked:false,writableLocked:false});
    await expect(page.locator("#console-run")).toBeEnabled();
    await page.locator("#console-source").fill(await source("solution"));
    await page.locator("#console-run").click();
    const rerun=await terminal(page,"succeeded");
    expect(rerun.checks.every(c=>c.state==="passed")).toBe(true);
    await expect.poll(()=>page.workers().length).toBe(0);
    expect(workers).toHaveLength(2);
    console.log("PRODUCT_V2_NATIVE_DECODER_CANCEL_CLOSURE_PASS",JSON.stringify(after));
  }finally{await page.evaluate(()=>window.__g4DecoderTrace.release()).catch(()=>{})}
});
