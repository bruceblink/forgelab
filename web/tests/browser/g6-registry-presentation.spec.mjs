import {test,expect} from "@playwright/test";
import {readFile} from "node:fs/promises";
import compiled from "../../src/runtime/catalog.generated.mjs";

const declarations=JSON.parse(await readFile(new URL("../../../experiments/product-registry.json",import.meta.url))).entries;

test("renders declared presentation for every exact registered experiment identity",async({page})=>{
  expect(declarations.length).toBe(compiled.length);
  for(const [i,entry] of compiled.entries()){
    const {binding}=entry,decl=declarations[i];
    expect([decl.experiment,decl.revision]).toEqual([binding.experiment,binding.revision]);
    // A new document avoids exercising the separate workspace-switch guard.
    await page.goto("about:blank");
    await page.goto("/#home/"+binding.manifest_sha256);
    await expect(page.locator("#resume-title")).toHaveText(decl.title);
    await expect(page.locator("#experiment-description")).toHaveText(decl.description);
    await expect(page.locator("#experiment-select")).toBeEnabled();
    await expect(page.locator("#experiment-select")).toHaveValue(binding.manifest_sha256);
    await expect(page.locator("#experiment-select option:checked")).toHaveText(decl.title+" ("+binding.revision+")");
    await expect(page.locator("#experiment-select option")).toHaveCount(compiled.length);
  }
});
