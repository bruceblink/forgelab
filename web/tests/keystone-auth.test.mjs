import test from "node:test";
import assert from "node:assert/strict";
import {createKeystoneAuth} from "../src/keystone-auth.ts";
import {createKeystoneBridge} from "../src/keystone-bridge.ts";
const TYPE="keystone-forgelab-session",ORIGIN="https://dash.likanug.top",TARGET="https://lab.likanug.top",NOW=1_800_000_000_000;
const token=(deadline=NOW+300_000)=>"fixture."+Buffer.from(JSON.stringify({exp:deadline/1000})).toString("base64url")+".fixture";
const access=(extra={})=>({authenticated:true,provider:"keystone",userId:"fixture-user",username:"fixture",roles:["admin","member"],plan:"pro",entitlements:["pro","premium"],capabilities:{read:true,run:true,premium:true,admin:true},...extra});
const success=(extra={})=>({type:TYPE,authenticated:true,status:"authenticated",targetOrigin:TARGET,accessToken:token(),access:access(),...extra});
const failure=(status,errorCode)=>({type:TYPE,authenticated:false,status,errorCode,targetOrigin:TARGET});
const api=(value=access())=>Response.json({success:true,data:value,error:null});
const apiError=(status,code)=>Response.json({success:false,data:null,error:{code}},{status});
const turn=()=>new Promise(resolve=>setImmediate(resolve));
function deferred(){let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}}
function harness(){
  const messages=[],responses=[],calls=[],states=[];
  let now=NOW,auth,scheduled;
  auth=createKeystoneAuth({
    bridge:async action=>{calls.push(["bridge",action]);assert.ok(messages.length,"unexpected bridge");return messages.shift()},
    access:async value=>{calls.push(["access",value]);assert.ok(responses.length,"unexpected API");const result=responses.shift();if(result instanceof Error)throw result;return result},
    now:()=>now,changed:()=>states.push(auth.snapshot()),
    schedule:(callback,delay)=>{const timer={callback,delay};scheduled=timer;return ()=>{if(scheduled===timer)scheduled=undefined}}
  });
  const signIn=async()=>{messages.push(success());responses.push(api());await auth.initialize();assert.equal(auth.snapshot().authenticated,true)};
  return {auth,messages,responses,calls,states,signIn,advance:ms=>{now+=ms},timer:()=>scheduled};
}
function empty(state,status,error){
  assert.equal(state.status,status);assert.equal(state.error,error);assert.equal(state.authenticated,false);
  assert.equal(state.username,undefined);assert.equal(state.plan,"guest");assert.deepEqual(state.roles,[]);
  assert.deepEqual(state.entitlements,[]);assert.deepEqual(state.capabilities,{read:false,run:false,premium:false,admin:false});
}
test("bridge privileges remain unpublished until fresh REST confirms current permissions",async()=>{
  const h=harness(),gate=deferred();h.messages.push(success());h.responses.push(gate.promise);
  const pending=h.auth.initialize();await turn();empty(h.auth.snapshot(),"checking",undefined);
  const free=access({plan:"free",roles:[],entitlements:[],capabilities:{read:false,run:false,premium:false,admin:false}});
  gate.resolve(api(free));await pending;assert.equal(h.auth.snapshot().authenticated,true);
  assert.equal(h.auth.snapshot().plan,"free");assert.deepEqual(h.auth.snapshot().capabilities,free.capabilities);
  assert.equal(await h.auth.getAccessToken(),token());assert.equal(h.states.some(x=>x.capabilities.admin),false);
});
for(const [label,status,code,expected,error] of [
  ["authorization outage","unavailable","authorization_unavailable","unavailable","authorization_unavailable"],
  ["session outage","unavailable","service_unavailable","unavailable","service_unavailable"],
  ["signed out","signed_out",undefined,"signed_out",undefined],
  ["denial","denied","permission_denied","denied","permission_denied"],
  ["timeout","timeout",undefined,"unavailable","bridge_timeout"],
  ["blocked popup","popup_blocked",undefined,"unavailable","popup_blocked"]
]){
  test("bridge "+label+" clears prior identity, token and capabilities",async()=>{
    const h=harness();await h.signIn();h.messages.push(failure(status,code));await h.auth.login();
    empty(h.auth.snapshot(),expected,error);assert.equal(h.calls.filter(([op])=>op==="access").length,1);
    assert.equal(h.timer(),undefined);h.messages.push(failure(status,code));
    await assert.rejects(h.auth.getAccessToken());empty(h.auth.snapshot(),expected,error);
  });
}
for(const [label,response,expected,error] of [
  ["503 policy",()=>apiError(503,"authorization_unavailable"),"unavailable","authorization_unavailable"],
  ["503 session",()=>apiError(503,"service_unavailable"),"unavailable","service_unavailable"],
  ["401",()=>apiError(401,"session_revoked"),"signed_out",undefined],
  ["403",()=>apiError(403,"permission_denied"),"denied","permission_denied"],
  ["500 malformed",()=>new Response("server error",{status:500}),"unavailable","service_unavailable"],
  ["network error",()=>new Error("fixture network error"),"unavailable","service_unavailable"],
  ["malformed capability",()=>api(access({capabilities:{admin:"true"}})),"unavailable","access_invalid"],
  ["different identity",()=>api(access({userId:"other-user"})),"unavailable","access_invalid"]
]){
  test("REST "+label+" does not retain old privileges",async()=>{
    const h=harness();await h.signIn();h.messages.push(success());h.responses.push(response());
    await h.auth.initialize();empty(h.auth.snapshot(),expected,error);assert.equal(h.timer(),undefined);
    h.messages.push(failure("signed_out"));await assert.rejects(h.auth.getAccessToken());
  });
}
test("expired and malformed bridge tokens never reach REST",async()=>{
  const h=harness();
  for(const candidate of [token(NOW-1),"not-a-token"]){h.messages.push(success({accessToken:candidate}));await h.auth.initialize();empty(h.auth.snapshot(),"unavailable","bridge_invalid")}
  assert.equal(h.calls.filter(([op])=>op==="access").length,0);
});
test("refresh failure clears capabilities and retry needs fresh verified access",async()=>{
  const h=harness();await h.signIn();h.advance(280_000);h.messages.push(failure("unavailable","authorization_unavailable"));
  await assert.rejects(h.auth.getAccessToken(),/authorization_unavailable/);empty(h.auth.snapshot(),"unavailable","authorization_unavailable");
  const next=token(NOW+600_000);h.messages.push(success({accessToken:next}));h.responses.push(api());
  assert.equal(await h.auth.getAccessToken(),next);assert.equal(h.auth.snapshot().authenticated,true);
});
test("late REST reply after logout cannot revive state",async()=>{
  const h=harness();await h.signIn();const gate=deferred();h.messages.push(success());h.responses.push(gate.promise);
  const refresh=h.auth.initialize();await turn();h.messages.push(failure("logged_out"));await h.auth.logout();
  gate.resolve(api());await refresh;empty(h.auth.snapshot(),"signed_out",undefined);
  const count=h.calls.length;await assert.rejects(h.auth.getAccessToken());await h.auth.initialize();assert.equal(h.calls.length,count);
});
test("unconfirmed logout stays locally signed out until explicit action",async()=>{
  const h=harness();await h.signIn();h.messages.push(failure("timeout"));await h.auth.logout();
  empty(h.auth.snapshot(),"unavailable","logout_unconfirmed");await assert.rejects(h.auth.getAccessToken());await h.auth.initialize();
  empty(h.auth.snapshot(),"unavailable","logout_unconfirmed");h.messages.push(failure("logged_out"));await h.auth.logout();
  empty(h.auth.snapshot(),"signed_out",undefined);h.messages.push(success());h.responses.push(api());await h.auth.login();
  assert.equal(h.auth.snapshot().authenticated,true);
});
test("superseded refresh cannot overwrite newer login",async()=>{
  const h=harness(),gate=deferred();h.messages.push(success());h.responses.push(gate.promise);
  const old=h.auth.initialize();await turn();const next=token(NOW+600_000);
  h.messages.push(success({accessToken:next}));h.responses.push(api(access({username:"new-user"})));await h.auth.login();
  gate.resolve(api());await old;assert.equal(h.auth.snapshot().username,"new-user");assert.equal(await h.auth.getAccessToken(),next);
});
test("concurrent refresh shares one exchange",async()=>{
  const h=harness(),gate=deferred();h.messages.push(gate.promise);h.responses.push(api());
  const a=h.auth.getAccessToken(),b=h.auth.getAccessToken();gate.resolve(success());
  assert.deepEqual(await Promise.all([a,b]),[token(),token()]);assert.equal(h.calls.filter(([op])=>op==="bridge").length,1);
});
test("snapshot mutation cannot change retained privileges",async()=>{
  const h=harness();await h.signIn();const state=h.auth.snapshot();state.capabilities.admin=false;state.roles.length=0;state.entitlements.length=0;
  assert.equal(h.auth.snapshot().capabilities.admin,true);assert.deepEqual(h.auth.snapshot().roles,["admin","member"]);
});
test("expiry notification clears retained state and token",async()=>{
  const h=harness();await h.signIn();const timer=h.timer();assert.equal(timer.delay,300_000);
  h.advance(300_000);timer.callback();empty(h.auth.snapshot(),"unavailable","session_expired");
  assert.equal(h.timer(),undefined);assert.equal(h.states.at(-1).status,"unavailable");
  h.messages.push(failure("signed_out"));await assert.rejects(h.auth.getAccessToken());
});
function browser(t){
  const previous={window:globalThis.window,document:globalThis.document};
  const listeners=new Set(),timers=new Map(),frames=[],popups=[];let id=0,blocked=false;
  globalThis.window={location:{origin:TARGET},
    addEventListener:(name,fn)=>{assert.equal(name,"message");listeners.add(fn)},
    removeEventListener:(name,fn)=>listeners.delete(fn),
    setTimeout:(fn,ms)=>{const key=++id;timers.set(key,{fn,ms});return key},
    clearTimeout:key=>timers.delete(key),
    open:()=>{if(blocked)return null;const popup={closed:false,close(){this.closed=true}};popups.push(popup);return popup}};
  globalThis.document={createElement:()=>({contentWindow:{},removed:false,remove(){this.removed=true}}),body:{append:frame=>frames.push(frame)}};
  t.after(()=>{for(const key of ["window","document"]){if(previous[key]===undefined)delete globalThis[key];else globalThis[key]=previous[key]}});
  return {listeners,timers,frames,popups,block:()=>{blocked=true},
    send:(source,data=success(),origin=ORIGIN)=>{for(const fn of [...listeners])fn({source,data,origin})},
    timeout:()=>{const entry=[...timers.values()][0];assert.ok(entry);entry.fn()}};
}
test("bridge binds origin, target, type and exact source window",async t=>{
  const h=browser(t),request=createKeystoneBridge(ORIGIN);let done=false;
  const p=request("session").then(x=>{done=true;return x}),frame=h.frames[0];
  h.send(frame.contentWindow,success(),"https://other.example");h.send({},success());
  h.send(frame.contentWindow,success({targetOrigin:"https://other.example"}));h.send(frame.contentWindow,success({type:"other-message"}));
  await turn();assert.equal(done,false);h.send(frame.contentWindow,success());assert.equal((await p).authenticated,true);
  assert.equal(frame.removed,true);assert.equal(h.listeners.size,0);assert.equal(h.timers.size,0);
});
test("timeout and superseded frame never consume later replies",async t=>{
  const h=browser(t),request=createKeystoneBridge(ORIGIN),old=request("session"),oldFrame=h.frames[0];
  const current=request("session"),frame=h.frames[1];assert.equal((await old).status,"superseded");assert.equal(oldFrame.removed,true);
  h.send(oldFrame.contentWindow,success());h.timeout();assert.equal((await current).status,"timeout");assert.equal(frame.removed,true);
  const next=request("session"),nextFrame=h.frames[2];h.send(frame.contentWindow,success());h.send(nextFrame.contentWindow,failure("signed_out"));
  assert.equal((await next).status,"signed_out");assert.equal(h.listeners.size,0);assert.equal(h.timers.size,0);
});
test("popup source is isolated and blocked popup is bounded",async t=>{
  const h=browser(t),request=createKeystoneBridge(ORIGIN),old=request("login"),first=h.popups[0],current=request("login"),second=h.popups[1];
  assert.equal((await old).status,"superseded");assert.equal(first.closed,true);h.send(first,success());h.send(second,success());
  assert.equal((await current).status,"authenticated");h.block();assert.equal((await request("login")).status,"popup_blocked");
  assert.equal(h.listeners.size,0);assert.equal(h.timers.size,0);
});
test("invalid and non-HTTPS origins create no browser channel",async t=>{
  const h=browser(t);
  for(const origin of ["not-a-url","http://dash.likanug.top","https://dash.likanug.top/path"]){
    assert.equal((await createKeystoneBridge(origin)("session")).status,"unavailable");
  }
  assert.equal(h.frames.length,0);assert.equal(h.listeners.size,0);
});

function fakeFetch(t,handler){
  const previous=globalThis.fetch;
  const calls=[];
  globalThis.fetch=async(url,options)=>{calls.push({url,options});return handler(url,options)};
  t.after(()=>{globalThis.fetch=previous});
  return calls;
}

test("logout sends credentialed JSON POST without a bridge iframe",async t=>{
  const h=browser(t),request=createKeystoneBridge(ORIGIN);
  const calls=fakeFetch(t,()=>Response.json(failure("logged_out")));
  assert.equal((await request("logout")).status,"logged_out");
  assert.equal(calls.length,1);
  const {url,options}=calls[0];
  assert.equal(url,ORIGIN+"/forgelab/session/logout");
  assert.equal(options.method,"POST");
  assert.equal(options.credentials,"include");
  assert.equal(options.cache,"no-store");
  assert.equal(options.redirect,"error");
  assert.equal(options.headers["content-type"],"application/json");
  assert.deepEqual(JSON.parse(options.body),{target_origin:TARGET});
  assert.equal(h.frames.length,0);
  assert.equal(h.listeners.size,0);assert.equal(h.timers.size,0);
});

test("logout 503 preserves the explicit unavailable contract",async t=>{
  const h=browser(t),request=createKeystoneBridge(ORIGIN);
  const calls=fakeFetch(t,()=>Response.json(failure("unavailable","service_unavailable"),{status:503}));
  assert.deepEqual(await request("logout"),failure("unavailable","service_unavailable"));
  assert.equal(calls.length,1);assert.equal(h.frames.length,0);
});

for(const [label,response] of [
  ["old server 404",()=>new Response("not found",{status:404})],
  ["denied 403",()=>new Response("forbidden",{status:403})],
  ["malformed JSON",()=>new Response("not json",{status:200})],
  ["wrong target",()=>Response.json({...failure("logged_out"),targetOrigin:"https://other.example"})],
  ["wrong type",()=>Response.json({...failure("logged_out"),type:"other"})],
  ["unexpected credential",()=>Response.json({...failure("logged_out"),accessToken:"fixture"})],
  ["wrong confirmation",()=>Response.json(failure("signed_out"))],
  ["503 false confirmation",()=>Response.json(failure("logged_out"),{status:503})],
  ["network rejection",()=>{throw Error("fixture network rejection")}]
]){
  test("logout "+label+" never falls back to GET or confirms success",async t=>{
    const h=browser(t),request=createKeystoneBridge(ORIGIN);
    const calls=fakeFetch(t,response);
    const result=await request("logout");
    assert.equal(result.status,"unavailable");
    assert.equal(calls.length,1);
    assert.equal(calls[0].options.method,"POST");
    assert.equal(h.frames.length,0);
    assert.equal(h.timers.size,0);
  });
}

test("logout timeout aborts its fetch and ignores late success",async t=>{
  const h=browser(t),request=createKeystoneBridge(ORIGIN),gate=deferred();
  const calls=fakeFetch(t,()=>gate.promise);
  const pending=request("logout");
  h.timeout();
  assert.equal((await pending).status,"timeout");
  assert.equal(calls[0].options.signal.aborted,true);
  gate.resolve(Response.json(failure("logged_out")));
  await turn();
  assert.equal(h.frames.length,0);assert.equal(h.listeners.size,0);assert.equal(h.timers.size,0);
});
