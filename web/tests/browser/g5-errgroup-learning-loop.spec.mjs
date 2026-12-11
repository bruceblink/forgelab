import {test,expect} from "@playwright/test";
import {readFile} from "node:fs/promises";
import entries from "../../src/runtime/catalog.generated.mjs";
import {verifyBinding,moduleDigest,validateEventShape} from "../../../runner/contract/validation.mjs";

const {binding,editor}=entries[0];
const root=new URL("../../public/runner-v2/"+binding.manifest_sha256+"/",import.meta.url);
const source=name=>readFile(new URL(name+".go.txt",root),"utf8");
const ready=async page=>{
  await page.goto("/");
  await expect(page.locator("#run")).toBeEnabled();
  expect(await page.evaluate(()=>crossOriginIsolated)).toBe(true);
};
const home=async page=>{
  await page.getByRole("button",{name:"Personal",exact:true}).click();
  await expect(page.locator("#run")).toBeEnabled();
};
const consoleView=async page=>{
  await page.locator('[aria-label="打开详情调试区"]').click();
  await expect(page.locator("#console-run")).toBeEnabled();
};
const terminal=async(page,state)=>{
  await expect(page.locator("#console-state")).toHaveText(state,{timeout:125000});
  const event=JSON.parse(await page.locator("#result").textContent());
  validateEventShape(event);
  expect(event.state).toBe(state);
  expect(event.experiment).toBe(binding.experiment);
  expect(event.revision).toBe(binding.revision);
  expect(event.result.manifest_sha256).toBe(binding.manifest_sha256);
  expect(event.result.toolchain_verified).toBe(true);
  expect(event.result.cleanup).toEqual({guest_stop:"stopped",worker_terminate:"called"});
  expect(event.result.resource_measurements.guest_memory_budget_mib).toBe(768);
  expect(event.result.resource_measurements.cpus).toBe(1);
  expect(event.result.compile_units).toHaveLength(4);
  expect(event.result.compile_units.every(u=>u.state==="compiled"&&u.exit_code===0)).toBe(true);
  expect(event.result.test_binaries).toHaveLength(1);
  expect(event.result.test_binaries.every(t=>t.link_state==="linked"&&t.link_exit_code===0)).toBe(true);
  await expect(page.locator("#console-run")).toBeEnabled();
  await expect.poll(()=>page.workers().length).toBe(0);
  return event;
};
const download=async page=>{
  const pending=page.waitForEvent("download");
  await page.locator("#export-data").click();
  const file=await pending;
  return JSON.parse(await readFile(await file.path(),"utf8"));
};
const identity=(data,edited)=>{
  expect(data.schema_version).toBe(2);
  expect(data.experiment).toBe(binding.experiment);
  expect(data.revision).toBe(binding.revision);
  expect(data.manifest_sha256).toBe(binding.manifest_sha256);
  expect(data.edit).toEqual({path:editor.path,source:edited});
};

test("G5 errgroup completes the learning loop and explicitly reruns an imported draft",async({page,browser})=>{
  test.setTimeout(300000);
  const workers=[];
  page.on("worker",worker=>workers.push(worker.url()));
  const starter=await source("starter");
  const reference=await source("solution");
  // A genuine authorized user edit, distinct from the fixed reference bytes.
  const edited=reference+"\n// G5 learning loop: preserve the cancellation solution.\n";
  const candidate=await verifyBinding(new Uint8Array(await readFile(new URL("manifest.json",root))),binding);
  const baseDigest=await moduleDigest(candidate,[]);
  const editDigest=await moduleDigest(candidate,[{path:editor.path,source:edited}]);
  expect(editDigest).not.toBe(baseDigest);
  expect(editDigest).not.toBe(await moduleDigest(candidate,[{path:editor.path,source:reference}]));

  await ready(page);
  await expect(page.locator("#resume-title")).toHaveText("Go errgroup cancellation");
  await expect(page.getByText("Observe cancellation propagation, worker shutdown, and the evidence produced by a real Guest run.",{exact:true})).toBeVisible();
  expect(await page.locator("#source").inputValue()).toBe(starter);
  await page.locator("#timeout").fill("120000");
  await page.locator("#run").click();
  const failure=await terminal(page,"failed");
  expect(failure.result.error_code).toBe("TEST_EXIT");
  expect(failure.result.exit_code).toBe(1);
  expect(failure.result.effective_module_sha256).toBe(baseDigest);
  expect(failure.result.checks.filter(c=>c.state==="failed")).toHaveLength(4);
  expect(failure.result.checks.filter(c=>c.state==="passed")).toHaveLength(1);
  await page.locator('[data-console-tab="evidence"]').click();
  await expect(page.locator("#console-checks li.check-failed")).toHaveCount(4);
  await expect(page.locator("#console-checks li.check-passed")).toHaveCount(1);
  await page.locator('[data-console-tab="logs"]').click();
  expect(await page.locator("#console-logs").textContent()).toBe(failure.result.output);

  await page.locator("#console-source").fill(edited);
  await page.locator("#console-run").click();
  const accepted=await terminal(page,"succeeded");
  expect(accepted.result.reason).toBe("accepted");
  expect(accepted.result.exit_code).toBe(0);
  expect(accepted.result.checks).toHaveLength(5);
  expect(accepted.result.checks.every(c=>c.state==="passed")).toBe(true);
  expect(accepted.result.effective_module_sha256).toBe(editDigest);
  expect(accepted.result.base_module_sha256).toBe(baseDigest);
  expect(accepted.result.artifact_sha256).toBe(failure.result.artifact_sha256);
  expect(accepted.result.output_truncated).toBe(false);
  expect(accepted.run_id).not.toBe(failure.run_id);

  await home(page);
  await expect(page.locator("#storage-status")).toHaveText("Local workspace saved.");
  const saved=await download(page);
  identity(saved,edited);
  expect(saved.history).toEqual([accepted,failure]);
  await page.reload();
  await expect(page.locator("#run")).toBeEnabled();
  await expect(page.locator("#source")).toHaveValue(edited);
  await expect(page.locator("#console-state")).toHaveText("idle");
  expect(page.workers()).toHaveLength(0);
  expect(workers).toHaveLength(2);
  const reopened=await download(page);
  identity(reopened,edited);
  expect(reopened.history).toEqual(saved.history);

  const fresh=await browser.newContext({acceptDownloads:true});
  try{
    const importedPage=await fresh.newPage();
    const freshWorkers=[];
    importedPage.on("worker",worker=>freshWorkers.push(worker.url()));
    await ready(importedPage);
    expect(await importedPage.locator("#source").inputValue()).toBe(starter);
    await importedPage.locator("#import-data").setInputFiles({name:"workspace.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(reopened))});
    await expect(importedPage.locator("#storage-status")).toContainText("Draft imported for the fixed v2 module.");
    await expect(importedPage.locator("#run")).toBeEnabled();
    await expect(importedPage.locator("#source")).toHaveValue(edited);
    await expect(importedPage.locator("#console-state")).toHaveText("idle");
    const imported=await download(importedPage);
    identity(imported,edited);
    expect(imported.history).toEqual([]);
    expect(imported.historical.imported_history).toEqual(saved.history);
    expect(freshWorkers).toHaveLength(0);

    await importedPage.locator("#timeout").fill("120000");
    await consoleView(importedPage);
    await importedPage.locator("#console-run").click();
    const rerun=await terminal(importedPage,"succeeded");
    expect(rerun.result.reason).toBe("accepted");
    expect(rerun.result.exit_code).toBe(0);
    expect(rerun.result.checks).toEqual(accepted.result.checks);
    expect(rerun.result.artifact_sha256).toBe(accepted.result.artifact_sha256);
    expect(rerun.result.effective_module_sha256).toBe(editDigest);
    expect([failure.run_id,accepted.run_id]).not.toContain(rerun.run_id);
    await home(importedPage);
    const rerunSaved=await download(importedPage);
    expect(rerunSaved.history).toEqual([rerun]);
    expect(rerunSaved.historical.imported_history).toEqual(saved.history);
    expect(freshWorkers).toHaveLength(1);
    expect([...workers,...freshWorkers].every(url=>/\/assets\/worker-v2-[^/]+\.js$/.test(url))).toBe(true);
    console.log("G5_ERRGROUP_LEARNING_LOOP_PASS",JSON.stringify({
      chromium:browser.version(),manifest:binding.manifest_sha256,
      artifact:accepted.result.artifact_sha256,base:baseDigest,edited:editDigest,
      runs:[failure,accepted,rerun],workers:workers.length+freshWorkers.length,
      imported_history_is_historical:true
    }));
  }finally{await fresh.close()}
});
