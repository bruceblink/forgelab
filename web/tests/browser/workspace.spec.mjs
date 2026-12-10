import {test,expect} from "@playwright/test";

test.describe("ForgeLab workspaces",()=>{
  // 验证个人工作区、管理员入口和编辑器展开保持可操作。
  test("switches between personal and administrator spaces",async({page})=>{
    await page.goto("/");
    await expect(page.locator("#personal-view")).toBeVisible();
    await page.getByRole("button",{name:"Administrator",exact:true}).click();
    await expect(page.locator("#admin-view")).toBeVisible();
    await expect(page.getByRole("heading",{name:"维护 ForgeLab 的内容与发布"})).toBeVisible();
    await page.getByRole("button",{name:"Personal",exact:true}).click();
    await expect(page.locator("#personal-view")).toBeVisible();
  });

  test("opens the Signal Console detail view",async({page})=>{
    await page.goto("/");
    await page.getByRole("button",{name:"打开详情调试区",exact:true}).click();
    await expect(page.locator("#console-view")).toBeVisible();
    await expect(page.locator("#console-source")).toBeVisible();
    await expect(page.locator("#console-source")).toHaveValue(/package taskgroup/);
    await expect(page.getByRole("heading",{name:"运行时检查 / Runtime Inspector"})).toBeVisible();
    await page.getByRole("button",{name:"测试证据 / Test Evidence",exact:true}).click();
    await expect(page.locator('[data-console-panel="evidence"]')).toBeVisible();
    await page.getByRole("button",{name:"运行日志 / Logs",exact:true}).click();
    await expect(page.locator('[data-console-panel="logs"]')).toBeVisible();
  });

  test("keeps the workspace inside a narrow viewport",async({page})=>{
    await page.setViewportSize({width:600,height:900});
    await page.goto("/");
    const width=await page.evaluate(()=>({client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));
    expect(width.scroll).toBeLessThanOrEqual(width.client);
  });

  test("switches the two personal prototype modes",async({page})=>{
    await page.goto("/");
    await expect(page.locator("#personal-view")).toHaveAttribute("data-mode","field");
    await page.getByRole("tab",{name:"Control Room Home",exact:true}).click();
    await expect(page.locator("#personal-view")).toHaveAttribute("data-mode","control");
    await expect(page.getByRole("heading",{name:"Welcome back."})).toBeVisible();
    await page.getByRole("tab",{name:"Field Station",exact:true}).click();
    await expect(page.locator("#personal-view")).toHaveAttribute("data-mode","field");
  });

  test("renders all administrator prototype tabs",async({page})=>{
    await page.goto("/");
    await page.getByRole("button",{name:"Administrator",exact:true}).click();
    for(const tab of ["Overview","Catalog","Access","Release"]){
      await page.getByRole("button",{name:tab,exact:true}).click();
      await expect(page.locator("#admin-content")).toContainText(tab === "Overview" ? "Catalog Integrity" : tab);
    }
  });
});
