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

  test("opens and expands the experiment editor",async({page})=>{
    await page.goto("/");
    await page.getByRole("button",{name:"打开详情调试区",exact:true}).click();
    await expect(page.locator("#editor-panel")).toHaveAttribute("open","");
    await page.getByRole("button",{name:"展开编辑器",exact:true}).click();
    await expect(page.getByRole("button",{name:"收起编辑器",exact:true})).toBeVisible();
    await expect(page.locator("#source")).toBeVisible();
  });

  test("keeps the workspace inside a narrow viewport",async({page})=>{
    await page.setViewportSize({width:600,height:900});
    await page.goto("/");
    const width=await page.evaluate(()=>({client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));
    expect(width.scroll).toBeLessThanOrEqual(width.client);
  });
});
