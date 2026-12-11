import {test,expect} from "@playwright/test";
import {readFile} from "node:fs/promises";
import entries from "../../src/runtime/catalog.generated.mjs";

const {binding,editor}=entries[0];
const workspaceKey="workspace-v2:"+binding.manifest_sha256;
const pendingKey="forgelab.pending."+workspaceKey;
const oldKey="forgelab."+workspaceKey;
const starter=await readFile(new URL("../../public/runner-v2/"+binding.manifest_sha256+"/starter.go.txt",import.meta.url),"utf8");
const draft=label=>({schema_version:2,experiment:binding.experiment,revision:binding.revision,manifest_sha256:binding.manifest_sha256,edit:{path:editor.path,source:starter+"\n// "+label+"\n"},activities:[],history:[]});
const ready=async page=>{await page.goto("/");await expect(page.locator("#run")).toBeEnabled();};
const reload=async page=>{await page.reload();await expect(page.locator("#run")).toBeEnabled();};
const importDraft=async(page,value)=>{
  await page.locator("#import-data").setInputFiles({name:"workspace.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(value))});
  await expect(page.locator("#run")).toBeEnabled();
};
const readStores=(page)=>page.evaluate(async ({workspaceKey,pendingKey,oldKey})=>{
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open("forgelab",1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
  try{
    const primary=await new Promise((resolve,reject)=>{const r=db.transaction("workspace","readonly").objectStore("workspace").get(workspaceKey);r.onsuccess=()=>resolve(r.result??null);r.onerror=()=>reject(r.error)});
    return {primary,pending:JSON.parse(localStorage.getItem(pendingKey)),old:JSON.parse(localStorage.getItem(oldKey))};
  }finally{db.close()}
},{workspaceKey,pendingKey,oldKey});
const faults=async page=>{
  await page.addInitScript(({pendingKey})=>{
    const open=IDBFactory.prototype.open;
    const getItem=Storage.prototype.getItem;
    const transaction=IDBDatabase.prototype.transaction;
    const setItem=Storage.prototype.setItem;
    const removeItem=Storage.prototype.removeItem;
    IDBFactory.prototype.open=function(...args){
      if(window.__failOpen)throw new DOMException("Injected unavailable IndexedDB","SecurityError");
      return open.apply(this,args);
    };
    Storage.prototype.getItem=function(key){
      if(this===localStorage&&key===pendingKey&&window.__failRead)throw new DOMException("Injected inaccessible fallback","SecurityError");
      return getItem.call(this,key);
    };
    IDBDatabase.prototype.transaction=function(stores,mode,...args){
      const tx=transaction.call(this,stores,mode,...args);
      if(mode==="readwrite"&&window.__failWrite)queueMicrotask(()=>tx.abort());
      return tx;
    };
    Storage.prototype.setItem=function(key,value){
      if(this===localStorage&&key===pendingKey&&window.__failFallback)throw new DOMException("Injected quota failure","QuotaExceededError");
      return setItem.call(this,key,value);
    };
    Storage.prototype.removeItem=function(key){
      if(this===localStorage&&key===pendingKey&&window.__failCleanup)throw new DOMException("Injected cleanup interruption","SecurityError");
      return removeItem.call(this,key);
    };
  },{pendingKey});
};

test("workspace recovers a pending draft after IndexedDB write abort and synchronizes it",async({page})=>{
  await faults(page);await ready(page);
  const original=draft("original"),pending=draft("pending"),committed=draft("committed");
  await importDraft(page,original);
  await expect(page.locator("#storage-status")).toContainText("Local workspace saved.");
  await page.evaluate(()=>window.__failWrite=true);
  await importDraft(page,pending);
  await expect(page.locator("#storage-status")).toContainText("saved to browser fallback");
  expect(await readStores(page)).toEqual({primary:original,pending,old:null});
  await reload(page);
  await expect(page.locator("#source")).toHaveValue(pending.edit.source);
  await expect(page.locator("#storage-status")).toContainText("Pending draft recovered.");
  await importDraft(page,committed);
  await expect(page.locator("#storage-status")).toContainText("Local workspace saved.");
  expect(await readStores(page)).toEqual({primary:committed,pending:null,old:null});
  await reload(page);
  await expect(page.locator("#source")).toHaveValue(committed.edit.source);
});

test("workspace retains an ambiguous historical fallback for export without replacing the primary",async({page})=>{
  await ready(page);
  const primary=draft("primary"),old=draft("old fallback");
  await importDraft(page,primary);
  await page.evaluate(({oldKey,old})=>localStorage.setItem(oldKey,JSON.stringify(old)),{oldKey,old});
  await reload(page);
  await expect(page.locator("#source")).toHaveValue(primary.edit.source);
  await expect(page.locator("#storage-status")).toContainText("commit order is unknown.");
  const dl=page.waitForEvent("download");
  await page.locator("#export-data").click();
  const exported=JSON.parse(await readFile(await (await dl).path(),"utf8"));
  expect(exported.historical.previous_fallback).toEqual(old);
  expect((await readStores(page)).old).toEqual(old);
});

test("workspace rejects false import success on simultaneous IndexedDB and fallback failure",async({page})=>{
  await faults(page);await ready(page);
  const original=draft("original"),failed=draft("unsaved"),recovered=draft("recovered");
  await importDraft(page,original);
  await page.evaluate(()=>{window.__failWrite=true;window.__failFallback=true});
  await importDraft(page,failed);
  await expect(page.locator("#storage-status")).toContainText("Local workspace save failed.");
  await expect(page.locator("#storage-status")).not.toContainText("Draft imported");
  await expect(page.locator("#source")).toHaveValue(failed.edit.source);
  expect(await readStores(page)).toEqual({primary:original,pending:null,old:null});
  await page.evaluate(()=>{window.__failWrite=false;window.__failFallback=false});
  await importDraft(page,recovered);
  expect(await readStores(page)).toEqual({primary:recovered,pending:null,old:null});
});

test("workspace recovers the same committed snapshot when pending cleanup fails",async({page})=>{
  await faults(page);await ready(page);
  const original=draft("original"),pending=draft("pending"),latest=draft("latest");
  await importDraft(page,original);
  await page.evaluate(()=>window.__failWrite=true);
  await importDraft(page,pending);
  await page.evaluate(()=>{window.__failWrite=false;window.__failCleanup=true});
  await importDraft(page,latest);
  await expect(page.locator("#storage-status")).toContainText("pending recovery cleanup could not be confirmed");
  expect(await readStores(page)).toEqual({primary:latest,pending:latest,old:null});
  await reload(page);
  await expect(page.locator("#source")).toHaveValue(latest.edit.source);
  await importDraft(page,latest);
  expect(await readStores(page)).toEqual({primary:latest,pending:null,old:null});
});

test("workspace retains the current draft on failed reset and clears both stores only on successful reset",async({page})=>{
  await faults(page);await ready(page);
  const original=draft("original"),pending=draft("pending");
  await importDraft(page,original);
  await page.evaluate(()=>window.__failWrite=true);
  await importDraft(page,pending);
  await page.locator("#reset-local").click();
  await expect(page.locator("#storage-status")).toContainText("Workspace reset incomplete.");
  await expect(page.locator("#source")).toHaveValue(pending.edit.source);
  expect(await readStores(page)).toEqual({primary:original,pending,old:null});
  await page.evaluate(()=>window.__failWrite=false);
  await page.locator("#reset-local").click();
  await expect(page.locator("#storage-status")).toHaveText("Current v2 workspace reset. Historical data preserved.");
  expect(await readStores(page)).toEqual({primary:null,pending:null,old:null});
  await reload(page);
  await expect(page.locator("#source")).toHaveValue(starter);
});

test("workspace preserves a pending draft if updating the recovery record fails before commit",async({page})=>{
  await faults(page);await ready(page);
  const original=draft("original"),pending=draft("pending"),blocked=draft("blocked");
  await importDraft(page,original);
  await page.evaluate(()=>window.__failWrite=true);
  await importDraft(page,pending);
  await page.evaluate(()=>{window.__failWrite=false;window.__failFallback=true});
  await importDraft(page,blocked);
  await expect(page.locator("#storage-status")).toContainText("Pending recovery could not be synchronized");
  await expect(page.locator("#source")).toHaveValue(blocked.edit.source);
  expect(await readStores(page)).toEqual({primary:original,pending,old:null});
  await reload(page);
  await expect(page.locator("#source")).toHaveValue(pending.edit.source);
});

test("workspace recovers an old fallback only when no valid primary or pending draft exists",async({page})=>{
  await ready(page);
  const old=draft("legacy fallback"),invalid={...draft("wrong revision"),revision:"wrong"};
  await page.evaluate(({oldKey,pendingKey,old,invalid})=>{
    localStorage.setItem(oldKey,JSON.stringify(old));
    localStorage.setItem(pendingKey,JSON.stringify(invalid));
  },{oldKey,pendingKey,old,invalid});
  await reload(page);
  await expect(page.locator("#source")).toHaveValue(old.edit.source);
  await expect(page.locator("#storage-status")).toContainText("Historical fallback draft recovered.");
  const dl=page.waitForEvent("download");
  await page.locator("#export-data").click();
  const exported=JSON.parse(await readFile(await (await dl).path(),"utf8"));
  expect(exported.historical.unrecognized_pending).toEqual(invalid);
});

test("workspace resets both fallback records when IndexedDB cannot open, without claiming primary deletion",async({page})=>{
  await faults(page);
  await page.addInitScript(()=>window.__failOpen=true);
  await ready(page);
  const pending=draft("fallback only"),old=draft("older fallback");
  await importDraft(page,pending);
  await expect(page.locator("#storage-status")).toContainText("saved to browser fallback");
  await page.evaluate(({oldKey,old})=>{
    localStorage.setItem(oldKey,JSON.stringify(old));
    localStorage.setItem("forgelab.activities",JSON.stringify([{title:"historical"}]));
    localStorage.setItem("unrelated","keep");
  },{oldKey,old});
  await reload(page);
  await expect(page.locator("#source")).toHaveValue(pending.edit.source);
  await page.locator("#reset-local").click();
  await expect(page.locator("#storage-status")).toHaveText("Browser fallback reset. IndexedDB unavailable; primary reset not confirmed. Historical data preserved.");
  await expect(page.locator("#source")).toHaveValue(starter);
  expect(await page.evaluate(({pendingKey,oldKey})=>({
    pending:localStorage.getItem(pendingKey),old:localStorage.getItem(oldKey),
    historical:localStorage.getItem("forgelab.activities"),unrelated:localStorage.getItem("unrelated")
  }),{pendingKey,oldKey})).toEqual({pending:null,old:null,historical:'[{"title":"historical"}]',unrelated:"keep"});
  await reload(page);
  await expect(page.locator("#source")).toHaveValue(starter);
});

test("workspace rejects reset when fallback cannot be read, preserving accessible primary",async({page})=>{
  await faults(page);await ready(page);
  const original=draft("primary"),pending=draft("pending");
  await importDraft(page,original);
  await page.evaluate(()=>window.__failWrite=true);
  await importDraft(page,pending);
  await page.evaluate(()=>{window.__failWrite=false;window.__failRead=true});
  await page.locator("#reset-local").click();
  await expect(page.locator("#storage-status")).toContainText("Workspace reset incomplete.");
  await expect(page.locator("#source")).toHaveValue(pending.edit.source);
  await page.evaluate(()=>window.__failRead=false);
  expect(await readStores(page)).toEqual({primary:original,pending,old:null});
});

test("workspace rejects fallback-only reset when fallback removal fails",async({page})=>{
  await faults(page);
  await page.addInitScript(()=>window.__failOpen=true);
  await ready(page);
  const pending=draft("keep failed reset"),old=draft("older");
  await importDraft(page,pending);
  await page.evaluate(({oldKey,old})=>{localStorage.setItem(oldKey,JSON.stringify(old));window.__failCleanup=true;},{oldKey,old});
  await page.locator("#reset-local").click();
  await expect(page.locator("#storage-status")).toContainText("Workspace reset incomplete.");
  await expect(page.locator("#source")).toHaveValue(pending.edit.source);
  expect(await page.evaluate(({pendingKey,oldKey})=>({pending:JSON.parse(localStorage.getItem(pendingKey)),old:JSON.parse(localStorage.getItem(oldKey))}),{pendingKey,oldKey})).toEqual({pending,old});
  await page.evaluate(()=>window.__failCleanup=false);
  await page.locator("#reset-local").click();
  await expect(page.locator("#storage-status")).toContainText("Browser fallback reset.");
  await reload(page);
  await expect(page.locator("#source")).toHaveValue(starter);
});

test("workspace reports an unconfirmed primary reset when an existing IndexedDB is temporarily unavailable",async({page})=>{
  await faults(page);await ready(page);
  const original=draft("existing primary"),pending=draft("fallback");
  await importDraft(page,original);
  await page.evaluate(()=>window.__failOpen=true);
  await importDraft(page,pending);
  await page.locator("#reset-local").click();
  await expect(page.locator("#storage-status")).toContainText("primary reset not confirmed");
  await expect(page.locator("#source")).toHaveValue(starter);
  await page.evaluate(()=>window.__failOpen=false);
  expect(await readStores(page)).toEqual({primary:original,pending:null,old:null});
  await reload(page);
  await expect(page.locator("#source")).toHaveValue(original.edit.source);
  await page.locator("#reset-local").click();
  await expect(page.locator("#storage-status")).toHaveText("Current v2 workspace reset. Historical data preserved.");
  expect(await readStores(page)).toEqual({primary:null,pending:null,old:null});
});
