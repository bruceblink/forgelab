// Actual client modules in Chromium against intercepted synthetic HTTPS
// endpoints. No production traffic or credentials.
import {test,expect} from "@playwright/test";
import {readFileSync} from "node:fs";
import ts from "typescript";
const LAB="https://lab.example.test",KEYSTONE="https://keystone.example.test";
const modules=Object.fromEntries(["keystone-auth","keystone-bridge"].map(name=>[name+".js",ts.transpileModule(
  readFileSync(new URL("../../src/"+name+".ts",import.meta.url),"utf8"),
  {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText]));
const access={authenticated:true,provider:"keystone",userId:"fixture-user",username:"fixture",roles:["admin"],plan:"pro",entitlements:["pro","premium"],capabilities:{read:true,run:true,premium:true,admin:true}};
const token="fixture."+Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+600})).toString("base64url")+".fixture";
test("cross-origin bridge and REST errors clear actual client permissions",async({page,context})=>{
  let bridgeStatus="authenticated",bridgeCode,apiStatus=200,apiRequests=0;
  await context.route(LAB+"/**",async route=>{
    const path=new URL(route.request().url()).pathname.slice(1);
    if(modules[path])return route.fulfill({contentType:"text/javascript",body:modules[path]});
    if(path!=="")return route.fulfill({status:404,body:""});
    return route.fulfill({contentType:"text/html",body:`<!doctype html><meta charset=utf-8>
      <div id="state"></div><button id="admin" disabled>Admin</button>
      <script type="module">
        import {createKeystoneAuth} from "./keystone-auth.js";
        import {createKeystoneBridge} from "./keystone-bridge.js";
        const auth=createKeystoneAuth({
          bridge:createKeystoneBridge(${JSON.stringify(KEYSTONE)}),
          access:token=>fetch(${JSON.stringify(KEYSTONE+"/api/v1/forgelab/access")},{
            headers:{authorization:"Bearer "+token},cache:"no-store"
          }),now:()=>Date.now(),
          changed:()=>{const state=auth.snapshot();document.querySelector("#state").textContent=state.status+":"+(state.error??"");document.querySelector("#admin").disabled=!state.capabilities.admin}
        });window.fixtureAuth=auth;
      </script>`});
  });
  await context.route(KEYSTONE+"/**",async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.pathname==="/forgelab/session"){
      expect(url.searchParams.get("target_origin")).toBe(LAB);
      const authenticated=bridgeStatus==="authenticated";
      const payload={type:"keystone-forgelab-session",targetOrigin:LAB,status:bridgeStatus,authenticated,
        ...(authenticated?{accessToken:token,access}:{errorCode:bridgeCode})};
      return route.fulfill({contentType:"text/html",headers:{"cache-control":"no-store"},
        body:`<!doctype html><script>parent.postMessage(${JSON.stringify(payload)},${JSON.stringify(LAB)})</script>`});
    }
    if(url.pathname==="/api/v1/forgelab/access"){
      const headers={"access-control-allow-origin":LAB,"access-control-allow-headers":"authorization","access-control-allow-methods":"GET, OPTIONS","cache-control":"no-store"};
      if(req.method()==="OPTIONS")return route.fulfill({status:204,headers,body:""});
      apiRequests++;expect(req.headers().authorization).toBe("Bearer "+token);
      return route.fulfill({status:apiStatus,headers,contentType:"application/json",body:JSON.stringify(
        apiStatus===200?{success:true,data:access,error:null}:{success:false,data:null,error:{code:"authorization_unavailable"}})});
    }
    return route.fulfill({status:404,body:""});
  });
  await page.goto(LAB+"/");await page.waitForFunction(()=>!!window.fixtureAuth);
  const initialize=()=>page.evaluate(()=>window.fixtureAuth.initialize());
  const read=()=>page.evaluate(()=>window.fixtureAuth.snapshot());
  await initialize();
  await expect(page.locator("#state")).toHaveText("authenticated:");
  await expect(page.locator("#admin")).toBeEnabled();expect(apiRequests).toBe(1);
  apiStatus=503;await initialize();
  await expect(page.locator("#state")).toHaveText("unavailable:authorization_unavailable");
  await expect(page.locator("#admin")).toBeDisabled();
  expect(await read()).toMatchObject({authenticated:false,roles:[],entitlements:[],plan:"guest",capabilities:{read:false,run:false,premium:false,admin:false}});
  bridgeStatus="unavailable";bridgeCode="service_unavailable";await initialize();
  await expect(page.locator("#state")).toHaveText("unavailable:service_unavailable");
  expect(apiRequests).toBe(2);expect(await page.locator("iframe").count()).toBe(0);
  bridgeStatus="authenticated";bridgeCode=undefined;apiStatus=200;await initialize();
  await expect(page.locator("#admin")).toBeEnabled();
  bridgeStatus="signed_out";await initialize();
  await expect(page.locator("#state")).toHaveText("signed_out:");await expect(page.locator("#admin")).toBeDisabled();
});

test("credentialed logout POST preserves same-site cookie on 503 and never uses GET",async({page,context})=>{
  // The two synthetic HTTPS origins share a site, as lab/dash.likanug.top do.
  // All service responses are intercepted; no production traffic or credentials.
  const cookieName="fixture_session",cookieValue="fixture-cookie";
  await context.addCookies([{name:cookieName,value:cookieValue,url:KEYSTONE+"/",
    secure:true,httpOnly:true,sameSite:"Lax"}]);
  let mode="unavailable",postRequests=0,legacyRequests=0;
  await context.route(LAB+"/**",async route=>{
    const path=new URL(route.request().url()).pathname.slice(1);
    if(modules[path])return route.fulfill({contentType:"text/javascript",body:modules[path]});
    if(path!=="")return route.fulfill({status:404,body:""});
    return route.fulfill({contentType:"text/html",body:`<!doctype html><script type="module">
      import {createKeystoneBridge} from "./keystone-bridge.js";
      window.logoutFixture=createKeystoneBridge(${JSON.stringify(KEYSTONE)});
    </script>`});
  });
  await context.route(KEYSTONE+"/**",async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.pathname==="/forgelab/session"){legacyRequests++;return route.fulfill({status:405,body:""});}
    if(url.pathname!=="/forgelab/session/logout")return route.fulfill({status:404,body:""});
    const headers={"access-control-allow-origin":LAB,"access-control-allow-credentials":"true",
      "access-control-allow-methods":"POST,OPTIONS","access-control-allow-headers":"content-type",
      "cache-control":"no-store"};
    if(req.method()==="OPTIONS")return route.fulfill({status:204,headers,body:""});
    postRequests++;
    expect(req.method()).toBe("POST");
    expect(req.postDataJSON()).toEqual({target_origin:LAB});
    const requestHeaders=await req.allHeaders();
    expect(requestHeaders.origin).toBe(LAB);
    expect(requestHeaders.cookie).toContain(cookieName+"="+cookieValue);
    if(mode==="unavailable"){
      return route.fulfill({status:503,headers,contentType:"application/json",body:JSON.stringify({
        type:"keystone-forgelab-session",authenticated:false,status:"unavailable",
        errorCode:"service_unavailable",targetOrigin:LAB})});
    }
    return route.fulfill({status:200,headers:{...headers,"set-cookie":
      cookieName+"=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax"},
      contentType:"application/json",body:JSON.stringify({
        type:"keystone-forgelab-session",authenticated:false,status:"logged_out",targetOrigin:LAB})});
  });
  await page.goto(LAB+"/");
  await page.waitForFunction(()=>typeof window.logoutFixture==="function");
  const logout=()=>page.evaluate(()=>window.logoutFixture("logout"));
  expect(await logout()).toMatchObject({status:"unavailable",errorCode:"service_unavailable"});
  expect((await context.cookies(KEYSTONE+"/")).some(c=>c.name===cookieName)).toBe(true);
  mode="success";
  expect(await logout()).toMatchObject({status:"logged_out",authenticated:false});
  expect((await context.cookies(KEYSTONE+"/")).some(c=>c.name===cookieName)).toBe(false);
  expect(postRequests).toBe(2);
  expect(legacyRequests).toBe(0);
  expect(await page.locator("iframe").count()).toBe(0);
});
