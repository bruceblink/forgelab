import {test,expect} from "@playwright/test";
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
