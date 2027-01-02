// Run with Node 24 after installing web's locked Playwright and Chromium.
// Use an isolated origin; never open a user's profile or a product URL.
import {chromium} from "../../web/node_modules/playwright/index.mjs";
import {stripTypeScriptTypes} from "node:module";
import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {catalog} from "../../web/src/runtime/product.mjs";

const source = stripTypeScriptTypes(await readFile(new URL("../src/storage.ts", import.meta.url), "utf8"));
const browser = await chromium.launch({headless:true});
async function historyPage() {
  const page = await browser.newPage();
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== "https://draft.invalid") return route.abort();
    if (url.pathname === "/") return route.fulfill({contentType:"text/html",body:"<!doctype html>"});
    if (url.pathname === "/storage.js") return route.fulfill({contentType:"text/javascript",body:source});
    if (!/^\/(web\/src\/runtime\/workspace-selection\.mjs|runner\/contract\/(validation\.mjs|schema\/[a-z.-]+\.json))$/.test(url.pathname)) return route.abort();
    return route.fulfill({body:await readFile(new URL("../.." + url.pathname, import.meta.url)),
      contentType:url.pathname.endsWith(".json") ? "application/json" : "text/javascript"});
  });
  await page.goto("https://draft.invalid");
  return page;
}

try {
  const page = await historyPage();
  const result = await page.evaluate(async entries => {
    const {createWorkspaceSelection} = await import("/web/src/runtime/workspace-selection.mjs");
    const {readBrowserWorkspace} = await import("/storage.js");
    const selection = createWorkspaceSelection(entries);
    const digest = selection.defaultBinding.manifest_sha256;
    const read = () => readBrowserWorkspace(digest, selection);
    const empty = await read();
    const created = (await indexedDB.databases()).some(db => db.name === "forgelab");
    const b = selection.defaultBinding, keys = selection.keysFor(b);
    const run = {contract_version:2, run_id:"sample", experiment:b.experiment, revision:b.revision,
      state:"failed", message:"test", error:{code:"test"}};
    const row = {schema_version:2, experiment:b.experiment, revision:b.revision, manifest_sha256:digest,
      edit:{path:b.editable_files[0], source:"old"}, activities:[], history:[run, {...run, revision:"foreign"}]};
    const open = version => new Promise((resolve,reject) => {
      const req = indexedDB.open("forgelab",version);
      req.onupgradeneeded = e => { if (!e.oldVersion) req.result.createObjectStore("workspace"); };
      req.onblocked = () => reject(Error("reader leaked a connection"));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const db = await open(1);
    await new Promise((resolve,reject) => {
      const tx = db.transaction("workspace","readwrite");
      tx.objectStore("workspace").put(row,keys.primary);
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
    db.close();
    localStorage.setItem(keys.pending,"{");
    const current = await read();
    const newer = await open(2);
    const future = await read();
    const original = await new Promise((resolve,reject) => {
      const req = newer.transaction("workspace").objectStore("workspace").get(keys.primary);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    newer.close();
    return [empty.reads.primary, created, current.origin, current.history.length,
      current.historyTrust, current.historical.map(h => h.origin), future.reads.primary,
      future.history.length, JSON.stringify(original) === JSON.stringify(row), localStorage.getItem(keys.pending)];
  }, catalog.registry);
  assert.deepEqual(result, ["missing",false,"primary",1,"display-only",
    ["invalid-pending","unrecognized-history"],"unavailable",0,true,"{"]);
  const inspect = () => page.evaluate(async entries => {
    const {createWorkspaceSelection} = await import("/web/src/runtime/workspace-selection.mjs");
    const {readTerminalSummary} = await import("/storage.js");
    const selection = createWorkspaceSelection(entries);
    const read = id => readTerminalSummary(selection, selection.defaultBinding.manifest_sha256, id);
    return Promise.all(["candidate","wrong","broken","large","foreign"].map(read));
  },catalog.registry);
  assert.deepEqual(await inspect(), Array(5).fill(null));
  assert.equal(await page.evaluate(async () => (await indexedDB.databases()).some(d => d.name === "forgelab-web-next-runs")),false);
  const outcomes = await page.evaluate(async entries => {
    const {createWorkspaceSelection} = await import("/web/src/runtime/workspace-selection.mjs");
    const {saveTerminal} = await import("/storage.js");
    const selection = createWorkspaceSelection(entries);
    const b = selection.defaultBinding;
    const event = {contract_version:2, run_id:"candidate", experiment:b.experiment,
      revision:b.revision, state:"cancelled", message:"Stopped"};
    const snapshot = {digest:b.manifest_sha256, runId:event.run_id, state:event.state,
      cancelRequested:true, event};
    const write = change => saveTerminal(selection, {...snapshot,...change});
    const race = await Promise.all([write({}),write({})]);
    const conflicting = await Promise.allSettled([
      write({event:{...event,message:"other"}}),
      write({runId:"wrong"}),
      write({state:"unavailable",event:undefined}),
      write({event:{...event,revision:"foreign"}}),
      write({state:"running",event:{...event,state:"running"}}),
    ]);
    return [race.sort(), conflicting.map(r => r.status), await write({})];
  },catalog.registry);
  assert.deepEqual(outcomes,[["duplicate","saved"],Array(5).fill("rejected"),"duplicate"]);
  await page.reload();
  const rows = await page.evaluate(async () => {
    const db = await new Promise((resolve,reject) => {
      const req = indexedDB.open("forgelab-web-next-runs",1);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve(req.result);
    });
    try {
      return await new Promise((resolve,reject) => {
        const req = db.transaction("terminals").objectStore("terminals").getAll();
        req.onsuccess = () => resolve(req.result.map(value => JSON.parse(value)));
        req.onerror = () => reject(req.error);
      });
    } finally { db.close(); }
  });
  assert.equal(rows.length,1);
  assert.equal(rows[0].event.run_id,"candidate");
  assert.equal(rows[0].event.state,"cancelled");
  assert.equal(rows[0].event.message,"Stopped");
  await page.evaluate(row => new Promise((resolve,reject) => {
    const req = indexedDB.open("forgelab-web-next-runs",1);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction("terminals","readwrite");
      const store = tx.objectStore("terminals");
      store.put(JSON.stringify(row),"wrong");
      store.put("{","broken");
      for (let i=0;i<10;i++) store.put("{","bad-"+i);
      store.put(JSON.stringify({...row,event:{...row.event,run_id:"large",message:"字".repeat(400000)}}),"large");
      store.put(JSON.stringify({...row,digest:"other",event:{...row.event,run_id:"foreign"}}),"foreign");
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      db.close();
    };
  }),rows[0]);
  assert.deepEqual(await inspect(),[{runId:"candidate",state:"cancelled",trust:"display-only",durationMs:null,exitCode:null},null,null,null,null]);
  const pages = await page.evaluate(async entries => {
    const {createWorkspaceSelection} = await import("/web/src/runtime/workspace-selection.mjs");
    const {readTerminalPage,saveTerminal} = await import("/storage.js");
    const selection = createWorkspaceSelection(entries);
    const b = selection.defaultBinding;
    for (let i=0;i<18;i++) {
      const runId = "run-" + String(i).padStart(2,"0");
      await saveTerminal(selection,{digest:b.manifest_sha256,runId,state:"cancelled",
        event:{contract_version:2,run_id:runId,experiment:b.experiment,revision:b.revision,
          state:"cancelled",message:"private"}});
    }
    let result = await readTerminalPage(selection,b.manifest_sha256);
    const sizes=[], ids=[];
    for (;;) {
      sizes.push(result.rows.length);
      ids.push(...result.rows.map(row=>row.runId));
      if (sizes.length > 4 || JSON.stringify(result).includes("private")) throw Error("page overflow");
      if (!result.next) break;
      result = await result.next();
    }
    return {sizes,ids};
  },catalog.registry);
  assert.deepEqual(pages.sizes,[0,7,10,2]);
  assert.deepEqual(pages.ids,["candidate", ...Array.from({length:18},(_,i)=>"run-"+String(i).padStart(2,"0"))]);
  const boundary = await page.evaluate(async entries => {
    const {createWorkspaceSelection} = await import("/web/src/runtime/workspace-selection.mjs");
    const {saveTerminal, readTerminalSummary} = await import("/storage.js");
    const selection = createWorkspaceSelection(entries);
    const b = selection.defaultBinding;
    const digest = b.manifest_sha256;
    const runId = "byte-boundary";
    const event = {contract_version:2, run_id:runId, experiment:b.experiment,
      revision:b.revision, state:"cancelled", message:"界"};
    const remaining = 1024 * 1024 - new TextEncoder().encode(JSON.stringify({digest,event})).length;
    event.message += "x".repeat(remaining);
    const write = message => saveTerminal(selection, {digest,runId,state:event.state,
      cancelRequested:true,event:{...event,message}});
    const failure = await write(event.message+"x").then(()=>"accepted", e=>e.name);
    if (failure !== "RangeError") return {failure};
    const saved = await write(event.message);
    const duplicate = await write(event.message);
    const summary = await readTerminalSummary(selection,digest,runId);
    return {failure,saved,duplicate,state:summary?.state};
  },catalog.registry);
  assert.deepEqual(boundary,{failure:"RangeError",saved:"saved",duplicate:"duplicate",state:"cancelled"});
  // A fresh browser context has its own empty history.
  const isolated = await historyPage();
  const capacity = await isolated.evaluate(async entries => {
    const {createWorkspaceSelection} = await import("/web/src/runtime/workspace-selection.mjs");
    const {saveTerminal,readTerminalSummary,TerminalStorageFull} = await import("/storage.js");
    const selection = createWorkspaceSelection(entries);
    const b = selection.defaultBinding;
    const digest = b.manifest_sha256;
    const write = (runId,message="ok") => saveTerminal(selection,{digest,runId,state:"cancelled",
      cancelRequested:true,event:{contract_version:2,run_id:runId,experiment:b.experiment,
        revision:b.revision,state:"cancelled",message}});
    for (let i=0;i<99;i++) await write("slot-"+i);
    const results = await Promise.allSettled([write("last-a"),write("last-b")]);
    return {
      saved:results.filter(r=>r.status==="fulfilled" && r.value==="saved").length,
      full:results.filter(r=>r.status==="rejected" && TerminalStorageFull && r.reason instanceof TerminalStorageFull).length,
      replay:await write("slot-0"),
      conflict:await write("slot-0","changed").then(()=>"accepted",e=>e.message),
      original:(await readTerminalSummary(selection,digest,"slot-0"))?.state,
    };
  },catalog.registry);
  assert.deepEqual(capacity,{saved:1,full:1,replay:"duplicate",conflict:"Conflicting terminal for run ID",original:"cancelled"});

  const observations=await historyPage();
  const cases=await observations.evaluate(async entries=>{
    const {createWorkspaceSelection}=await import("/web/src/runtime/workspace-selection.mjs");
    const {saveTerminal,readTerminalSummary}=await import("/storage.js");
    const selection=createWorkspaceSelection(entries), b=selection.defaultBinding, digest=b.manifest_sha256;
    const cases=[];
    for (const [n,result] of [undefined,{duration_ms:0,exit_code:0},{duration_ms:12,exit_code:-1},
      {duration_ms:-1,exit_code:-2},{duration_ms:"3",exit_code:1.5},{duration_ms:2**53,exit_code:null}].entries()) {
      const runId="obs-"+n;
      const event={contract_version:2,run_id:runId,experiment:b.experiment,revision:b.revision,state:"failed",message:"synthetic",result};
      await saveTerminal(selection,{digest,runId,state:event.state,event,cancelRequested:false});
      const row=await readTerminalSummary(selection,digest,runId);
      cases.push([row.durationMs,row.exitCode]);
    }
    return cases;
  },catalog.registry);

  assert.deepEqual(cases,[[null,null],[0,0],[12,-1],[null,null],[null,null],[null,null]]);
  console.log("Chromium",browser.version(),"read-only history and version isolation, atomic terminal replay passed");
} finally {
  await browser.close();
}
