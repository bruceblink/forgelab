import {test,expect} from "@playwright/test";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
const negative=process.env.FORGELAB_NEGATIVE_CONTROL==="1";
const sha=s=>createHash("sha256").update(s).digest("hex");
test.describe("editable Go lab in real Guest",()=>{
  test.skip(negative,"compiler pack distributed only in positive build");
  async function prepare(page){
    await page.goto("/");
    await page.locator("#editor-panel summary").click();
    await page.locator("#load-starter").click();
    await expect(page.locator("#source")).not.toHaveValue("");
    await expect(page.locator("#run-edited")).toBeEnabled();
  }
  async function run(page,source,state,consoleMode=false){
    await page.locator(consoleMode?"#console-source":"#source").fill(source);
    if(!consoleMode)await page.locator("#timeout").fill("120000");
    await page.locator(consoleMode?"#console-run":"#run-edited").click();
    await expect(page.locator("#state")).toHaveText(state,{timeout:125000});
    const result=JSON.parse(await page.locator("#result").textContent()).result;
    expect(result.source_sha256).toBe(sha(source));
    // These lines are captured from actual Guest compiler/linker version commands.
    expect(result.output).toMatch(/(?:^|\n)compile version go1\.27\.4(?:\s|$)/);
    expect(result.output).toMatch(/(?:^|\n)link version go1\.27\.4(?:\s|$)/);
    await expect.poll(()=>page.workers().length).toBe(0);
    console.log("editable",result.reason,result.duration_ms,"ms");
    return result;
  }
  test("starter fails then modified reference source compiles and passes",async({page})=>{
    test.setTimeout(300000);
    await prepare(page);
    const starter=await page.locator("#source").inputValue();
    const bad=await run(page,starter,"failed");
    expect(bad.reason).toBe("process_error");
    expect(bad.artifact_sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(bad.exit_code).not.toBe(0);
    expect(bad.checks.some(c=>c.state==="failed")).toBe(true);
    await page.locator("#console-reset").click();
    const solution=await readFile(new URL("../../public/go-lab/solution.go.txt",import.meta.url),"utf8");
    const good=await run(page,solution,"succeeded",true);
    expect(good.exit_code).toBe(0);expect(good.checks).toHaveLength(5);
    expect(good.checks.every(c=>c.state==="passed")).toBe(true);
    expect(good.artifact_sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(good.artifact_sha256).not.toBe(bad.artifact_sha256);
  });
  test("syntax error is a compile failure, not a test result",async({page})=>{
    test.setTimeout(150000);
    await prepare(page);
    const result=await run(page,"package main\nfunc {","failed");
    expect(result.reason).toBe("compile_error");
    expect(result.exit_code).toBeNull();
    expect(result.artifact_sha256).toBeUndefined();
    expect(result.checks.every(c=>c.state==="not_run")).toBe(true);
  });
});
