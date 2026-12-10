// Actual Runner v2 process lifecycle. All faults use reviewed input or
// authorized source edits; no injected precompiled experiment executables.
import {test,expect} from "@playwright/test";
import {readFile} from "node:fs/promises";
import entries from "../../src/runtime/catalog.generated.mjs";

const {binding}=entries[0];
const prefix="/runner-v2/"+binding.manifest_sha256+"/";
const root=new URL("../../public"+prefix,import.meta.url);
const reference=await readFile(new URL("solution.go.txt",root),"utf8");
async function ready(page){
  await page.goto("/");
  await expect(page.locator("#run")).toBeEnabled();
}
async function result(page,state){
  await expect(page.locator("#console-state")).toHaveText(state,{timeout:125000});
  const e=JSON.parse(await page.locator("#result").textContent());
  expect(e.contract_version).toBe(2);expect(e.revision).toBe(binding.revision);
  expect(e.state).toBe(state);
  return e.result;
}
async function edit(page,source,deadline=120000){
  await page.locator("#timeout").fill(String(deadline));
  await page.getByRole("button",{name:"打开详情调试区",exact:true}).click();
  await page.locator("#console-source").fill(source);
  await page.locator("#console-run").click();
}
test("rejects missing bound Manifest before Guest start",async({page,context})=>{
  await context.route("**"+prefix+"manifest.json",r=>r.fulfill({status:404,body:"missing"}));
  await ready(page);await page.locator("#run").click();
  const r=await result(page,"failed");
  expect(r.error_code).toBe("MANIFEST_UNAVAILABLE");
  expect(r.cleanup.guest_stop).toBe("not_started");
  expect(r.exit_code).toBeNull();
  await expect.poll(()=>page.workers().length).toBe(0);
});
test("rejects syntax error in actual trusted Guest parser",async({page})=>{
  test.setTimeout(150000);
  await ready(page);await edit(page,"package taskgroup\nfunc Broken( {");
  const r=await result(page,"failed");
  expect(r.error_code).toBe("COMPILE_SYNTAX");
  expect(r.exit_code).toBeNull();
  expect(r.cleanup).toEqual({guest_stop:"stopped",worker_terminate:"called"});
  expect(r.compile_units.every(u=>u.state==="not_run")).toBe(true);
  expect(r.effective_module_sha256).toBeUndefined();
});
test("actual running deadline terminates a busy test process and allows rerun",async({page})=>{
  test.setTimeout(300000);
  const workers=[];page.on("worker",w=>workers.push(w.url()));
  await ready(page);
  await edit(page,reference+'\nfunc init(){ println("busy-v2-start"); for {} }\n',60000);
  await expect(page.locator("#state")).toHaveAttribute("data-phase","test",{timeout:55000});
  const r=await result(page,"timeout");
  expect(r.error_code).toBe("DEADLINE");expect(r.duration_ms).toBeGreaterThanOrEqual(60000);
  expect(r.output).toContain("busy-v2-start");
  expect(r.test_binaries[0].test_state).toBe("interrupted");
  expect(r.test_binaries[0].test_exit_code).toBeNull();
  expect(r.cleanup).toEqual({guest_stop:"unconfirmed",worker_terminate:"called"});
  await expect.poll(()=>page.workers().length).toBe(0);
  await expect(page.locator("#console-run")).toBeEnabled();
  await page.getByRole("button",{name:"Personal",exact:true}).click();
  await edit(page,reference);
  const fresh=await result(page,"succeeded");
  expect(fresh.checks.every(c=>c.state==="passed")).toBe(true);
  expect(fresh.cleanup).toEqual({guest_stop:"stopped",worker_terminate:"called"});
  await expect.poll(()=>page.workers().length).toBe(0);
  expect(workers).toHaveLength(2);
  console.log("PRODUCT_V2_RUNNING_DEADLINE_RERUN_PASS",r.duration_ms);
});
test("real output overflow retains exactly the bounded prefix and cannot accept",async({page})=>{
  test.setTimeout(150000);
  await ready(page);
  const source=reference+'\nfunc init(){ for i:=0; i<1400; i++ { println("'+("A".repeat(63))+'") } }\n';
  await edit(page,source);
  const r=await result(page,"failed");
  expect(r.error_code).toBe("OUTPUT_TRUNCATED");expect(r.reason).toBe("incomplete_acceptance");
  expect(r.exit_code).toBe(0);expect(r.output_truncated).toBe(true);
  expect(r.resource_measurements.output_bytes).toBe(65536);
  expect(new TextEncoder().encode(r.output).byteLength).toBe(65536);
  expect(r.test_binaries[0].test_state).toBe("passed");
  expect(r.cleanup).toEqual({guest_stop:"stopped",worker_terminate:"called"});
  await expect.poll(()=>page.workers().length).toBe(0);
  console.log("PRODUCT_V2_REAL_OVERFLOW_PASS",r.resource_measurements.output_bytes);
});
