// Exercise the built app on a fresh origin; no user database or network.
import {chromium} from "../../web/node_modules/playwright/index.mjs";
import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
const [lab,other] = JSON.parse(await readFile(new URL("../src/catalog.generated.json",import.meta.url)));
const browser = await chromium.launch({headless:true});
try {
  const page = await browser.newPage({viewport:{width:375,height:750}});
  page.setDefaultTimeout(3500);
  const errors=[];
  page.on("pageerror", e=>errors.push(e.name));
  await page.route("**/*", async route=>{
    const url=new URL(route.request().url());
    if(url.origin!=="https://runs.invalid")return route.abort();
    const path=url.pathname==="/"?"index.html":url.pathname.slice(1);
    if(!/^(index\.html|assets\/[\w.-]+)$/.test(path))return route.abort();
    return route.fulfill({path:new URL("../dist/"+path,import.meta.url).pathname});
  });
  await page.goto("https://runs.invalid/#evidence");
  const picker=page.getByRole("combobox",{name:"Experiment revision"});
  await picker.selectOption(lab.digest);
  const status=page.locator("#run-list-status");
  const wait=text=>status.filter({hasText:text}).waitFor();
  await wait("No saved runs");
  await page.evaluate(async lab=>{
    const db=await new Promise((resolve,reject)=>{
      const r=indexedDB.open("forgelab-web-next-runs",1);
      r.onupgradeneeded=()=>r.result.createObjectStore("terminals");
      r.onsuccess=()=>resolve(r.result);
      r.onerror=()=>reject(r.error);
    });
    const tx=db.transaction("terminals","readwrite"),store=tx.objectStore("terminals");
    for(let i=0;i<10;i++)store.put("invalid","bad"+i);
    for(let i=0;i<11;i++){
      const id="run-"+String(i).padStart(2,"0");
      store.put(JSON.stringify({digest:lab.digest,event:{contract_version:2,experiment:lab.experiment,
        revision:lab.revision,run_id:id,state:i===2?"failed":i===3?"timeout":"cancelled",message:"not for display",
        result:i===0?{duration_ms:0,exit_code:0}:undefined}}),id);
    }
    await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=reject});
    db.close();
  },lab);
  const refresh=page.getByRole("button",{name:"Refresh history"});
  const next=page.getByRole("button",{name:"Next page"});
  await refresh.click();
  await wait("No matching runs on this page");
  await next.focus();
  await page.keyboard.press("Enter");
  await wait("10 runs");
  assert.equal(await page.locator("#saved-runs li").count(),10);
  assert.match(await page.innerText("#saved-runs"),/run-00 · cancelled · 0 ms · Exit 0/);
  assert.match(await page.innerText("#saved-runs"),/run-01 · cancelled · Duration unknown · Exit unknown/);
  assert(await next.evaluate(el=>document.activeElement===el));
  const identity = page.locator("#saved-runs details").first();
  assert.equal(await identity.count(),1);
  await identity.locator("summary").press("Enter");
  const text = await identity.innerText();
  for (const value of [lab.experiment, lab.revision, lab.digest, "not verified"]) assert(text.includes(value));
  assert.doesNotMatch(text,/not for display/);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await next.focus();
  assert(await next.evaluate(el=>document.activeElement===el));
  await page.keyboard.press("Enter");
  await wait("Last page");
  assert.match(await page.innerText("#saved-runs"),/run-10.*cancelled/s);
  assert.doesNotMatch(await page.innerText("body"),/not for display/);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  const outcome=page.getByRole("combobox",{name:"Run status"});
  assert.equal(await outcome.count(),1);
  for (const [value,count] of [["failed",1],["timeout",1],["cancelled",8],["succeeded",0],["",10]]) {
    await outcome.selectOption(value);
    await wait("Page 1 · No matching runs");
    await next.click();
    await wait("Page 2 · ");
    assert.equal(await status.textContent(),"Page 2 · " + (count ? count + (count===1?" run":" runs") : "No matching runs on this page"));
    const items=await page.locator("#saved-runs li").allTextContents();
    assert.equal(items.length,count);
    assert(items.every(text=>text.includes(" · "+value+" · ")||!value));
    assert(await next.isEnabled());
  }
  await picker.selectOption(other.digest);
  await wait("No matching runs on this page");
  assert.equal(await page.locator("#saved-runs li").count(),0);
  await page.evaluate(()=>{
    const open=indexedDB.open.bind(indexedDB);
    indexedDB.open=(...args)=>{indexedDB.open=open;throw Error("test read failure")};
  });
  await refresh.click();
  await wait("Could not read");
  await page.getByRole("button",{name:"Retry page"}).click();
  await wait("No matching runs on this page");
  // Deliver an old first-page response after the new experiment reached page two.
  await page.evaluate(()=>{
    const open=indexedDB.open.bind(indexedDB);
    indexedDB.open=(...args)=>{
      indexedDB.open=open;
      const hold={};
      window.releaseRead=()=>new Promise(resolve=>{
        const r=open(...args);
        r.onsuccess=()=>{
          hold.result=r.result;
          const transaction=r.result.transaction.bind(r.result);
          r.result.transaction=(...args)=>{
            const tx=transaction(...args);
            tx.addEventListener("complete",()=>setTimeout(resolve,0));
            return tx;
          };
          hold.onsuccess();
        };
      });
      return hold;
    };
  });
  await refresh.click();
  await wait("Reading saved runs");
  await picker.selectOption(lab.digest);
  await wait("No matching runs on this page");
  await next.click();
  await wait("10 runs");
  await page.evaluate(()=>window.releaseRead());
  assert.equal(await page.locator("#saved-runs li").count(),10);
  for (const theme of ["dark","light"]) {
    await page.locator("#theme").selectOption(theme);
    assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),theme);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await page.locator(".run-list a").click();
  await page.waitForURL("https://runs.invalid/#workspace/"+lab.digest);
  await page.locator('[data-area="evidence"]').click();
  await wait("No matching runs on this page");
  assert.equal(await picker.inputValue(),lab.digest);
  assert.deepEqual(errors,[]);
  console.log("Run list: empty, gaps, pagination, keyboard, scope and retry passed");
} finally {await browser.close()}
