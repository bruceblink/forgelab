import {test,expect} from "@playwright/test";
import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
const negative = process.env.FORGELAB_NEGATIVE_CONTROL === "1";
test("real Unkernel fixture, not mocked",async({page})=>{
  await page.goto("/");
  await expect(page.locator("#state")).toHaveText("idle");
  expect(await page.evaluate(()=>crossOriginIsolated)).toBe(true);
  await page.locator("#run").click();
  await expect(page.locator("#state")).toHaveText(negative?"failed":"succeeded",{timeout:65000});
  const event=JSON.parse(await page.locator("#result").textContent());
  expect(event.result.artifact_sha256).toMatch(/^[a-f0-9]{64}$/);
  if (negative) {
    expect(event.result.exit_code).not.toBe(0);
    expect(event.result.checks.some(c=>c.state==="failed")).toBe(true);
  } else {
    expect(event.result.exit_code).toBe(0);
    expect(event.result.checks).toHaveLength(5);
    expect(event.result.checks.every(c=>c.state==="passed")).toBe(true);
    expect(event.result.output_truncated).toBe(false);
  }
  await expect(page.locator("#run")).toBeEnabled();
});
test("cancel and reset remain responsive",async({page})=>{
  await page.goto("/");
  await page.evaluate(()=>{document.querySelector("#run").click();document.querySelector("#cancel").click();});
  await expect(page.locator("#state")).toHaveText("cancelled");
  await page.locator("#reset").click();
  await expect(page.locator("#state")).toHaveText("idle");
});
test("missing manifest fails closed",async({page,context})=>{
  await context.route("**/runtime-assets/manifest.json",route=>route.fulfill({status:404,body:"missing"}));
  await page.goto("/");await page.locator("#run").click();
  await expect(page.locator("#state")).toHaveText("failed",{timeout:65000});
  const event=JSON.parse(await page.locator("#result").textContent());
  expect(event.result.reason).toBe("artifact_error");
});

test("corrupt artifact cannot start the guest",async({page,context})=>{
  await context.route("**/runtime-assets/fixture.test",route=>route.fulfill({body:"corrupted",contentType:"application/octet-stream"}));
  await page.goto("/");await page.locator("#run").click();
  await expect(page.locator("#state")).toHaveText("failed",{timeout:65000});
  const event=JSON.parse(await page.locator("#result").textContent());
  expect(event.result.reason).toBe("artifact_error");
  expect(event.result.artifact_sha256).toBeUndefined();
  await expect.poll(()=>page.workers().length).toBe(0);
});
async function serveFixture(context, name) {
  // Test-only routing: same real runtime, a different fixed ARM64 executable.
  const bytes=await readFile(new URL("./fixtures/"+name+".test",import.meta.url));
  const digest=createHash("sha256").update(bytes).digest("hex");
  const manifest=JSON.parse(await readFile(new URL("../../dist/runtime-assets/manifest.json",import.meta.url),"utf8"));
  manifest.artifact_sha256=digest;
  await context.route("**/runtime-assets/manifest.json",route=>route.fulfill({json:manifest}));
  await context.route("**/runtime-assets/fixture.test",route=>route.fulfill({body:bytes,contentType:"application/octet-stream"}));
}
async function startBusy(page,context,timeoutMs) {
  await serveFixture(context,"busy");
  await page.goto("/");
  await page.locator("#timeout").fill(String(timeoutMs));
  await page.locator("#run").click();
  // Actual nonempty guest pipe output precedes termination, not a synthetic Worker.
  await expect(page.locator("#state")).toHaveAttribute("data-phase","guest_output",{timeout:Math.min(timeoutMs-1000,15000)});
  await expect(page.locator("#state")).toHaveText("running");
  expect(page.workers().length).toBeGreaterThan(0);
}
async function rerunReference(page,context) {
  await context.unroute("**/runtime-assets/manifest.json");
  await context.unroute("**/runtime-assets/fixture.test");
  await expect.poll(()=>page.workers().length).toBe(0);
  await page.locator("#reset").click();
  await page.locator("#timeout").fill("60000");
  await page.locator("#run").click();
  await expect(page.locator("#state")).toHaveText("succeeded",{timeout:65000});
  await expect.poll(()=>page.workers().length).toBe(0);
}
test.describe("actual running Guest lifecycle",()=>{
  test.skip(negative,"CI-only stress fixtures run in the positive matrix job");
  test("cancel a running ARM64 busy loop and rebuild a fresh Worker",async({page,context})=>{
    await startBusy(page,context,60000);
    await page.locator("#cancel").click();
    await expect(page.locator("#state")).toHaveText("cancelled");
    const event=JSON.parse(await page.locator("#result").textContent());
    expect(event.result.reason).toBe("cancelled");
    await rerunReference(page,context);
  });
  test("host deadline stops a running ARM64 busy loop and allows a fresh run",async({page,context})=>{
    await startBusy(page,context,20000);
    await expect(page.locator("#state")).toHaveText("timeout",{timeout:30000});
    const event=JSON.parse(await page.locator("#result").textContent());
    expect(event.result.reason).toBe("deadline_exceeded");
    expect(event.result.duration_ms).toBeGreaterThanOrEqual(19900);
    await rerunReference(page,context);
  });
  test("real guest output overflow cannot report success",async({page,context})=>{
    await serveFixture(context,"overflow");
    await page.goto("/");await page.locator("#run").click();
    await expect(page.locator("#state")).toHaveText("failed",{timeout:65000});
    const event=JSON.parse(await page.locator("#result").textContent());
    expect(event.result.exit_code).toBe(0);
    expect(event.result.output_truncated).toBe(true);
    expect(event.result.reason).toBe("incomplete_acceptance");
    expect(event.result.checks.every(c=>c.state==="passed")).toBe(true);
    expect(new TextEncoder().encode(event.result.output).length).toBe(65536);
    await expect.poll(()=>page.workers().length).toBe(0);
  });
});
