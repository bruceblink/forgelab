import test from "node:test";
import assert from "node:assert/strict";
import {validate,validateModule,fromGuest,CHECKS,BoundedOutput,MAX_OUTPUT} from "../src/runtime/protocol.mjs";
import {runExperiment} from "../src/runtime/host.mjs";
const req={run_id:"r1",experiment:"go-errgroup-cancellation",revision:"v1",timeout_ms:1000};
const output=CHECKS.map(name=>"--- PASS: "+name+" (0.00s)").join("\n");
const good={reason:"executed",exit_code:0,output,output_truncated:false,artifact_sha256:"a".repeat(64)};
test("registry and exact keys",()=>{
  assert.equal(validate(req),req);
  for(const r of [{...req,command:"sh"},{...req,revision:"v2"},{...req,timeout_ms:999},{...req,run_id:" "}])assert.throws(()=>validate(r));
});
test("complete Go module validation rejects unsafe or incomplete file sets",()=>{
  const module={module_path:"github.com/bruceblink/forgelab/experiments/go-errgroup-cancellation",files:[
    {path:"solution/main.go",content:"package main\n"},
    {path:"solution/main_test.go",content:"package main\n"},
  ]};
  assert.equal(validateModule(module),module);
  for (const bad of [
    {...module,files:[...module.files,{path:"../escape.go",content:"package main"}]},
    {...module,files:[...module.files,{path:"solution/main.go",content:"package main"}]},
    {...module,module_path:"example.invalid/mod"},
  ]) assert.throws(()=>validateModule(bad));
});
test("acceptance requires real exit, digest, every check once and complete output",()=>{
  assert.equal(fromGuest(good).reason,"accepted");
  for(const g of [{...good,exit_code:1},{...good,output_truncated:true},{...good,output:output+"\n"+output},{...good,output:"PASS"},{...good,artifact_sha256:undefined},{...good,reason:"accepted"}])
    assert.notEqual(fromGuest(g).reason,"accepted");
});
test("bounded merged output",()=>{
  const b=new BoundedOutput();b.write(new Uint8Array(MAX_OUTPUT-2));b.write(new Uint8Array(10));
  assert.equal(b.text().length,MAX_OUTPUT);assert.equal(b.truncated,true);
});
function worker(send) {return {terminated:false,postMessage(){send(this)},terminate(){this.terminated=true}};}
test("completion terminates worker before terminal event",async()=>{
  const events=[];const w=worker(w=>queueMicrotask(()=>w.onmessage({data:{kind:"result",result:good}})));
  const result=await runExperiment(req,e=>{events.push(e.state);if(e.result)assert.equal(w.terminated,true)},undefined,()=>w);
  assert.deepEqual(events,["queued","running","succeeded"]);assert.equal(result.result.reason,"accepted");
});
test("cancel terminates worker once",async()=>{
  const events=[];const w=worker(()=>{});const controller=new AbortController();
  const p=runExperiment(req,e=>events.push(e.state),controller.signal,()=>w);controller.abort();
  assert.equal((await p).state,"cancelled");assert.equal(w.terminated,true);assert.deepEqual(events,["queued","running","cancelled"]);
});
test("deadline terminates silent worker",async()=>{
  const w=worker(()=>{});const result=await runExperiment(req,()=>{},undefined,()=>w);
  assert.equal(result.state,"timeout");assert.equal(w.terminated,true);
});
test("worker loss and malformed result fail closed",async()=>{
  for(const send of [w=>queueMicrotask(()=>w.onerror({})),w=>queueMicrotask(()=>w.onmessage({data:{kind:"unknown"}}))]){
    const w=worker(send);const result=await runExperiment(req,()=>{},undefined,()=>w);assert.equal(result.state,"failed");assert.equal(w.terminated,true);
  }
});
test("invalid request never creates worker",async()=>{
  const result=await runExperiment({...req,revision:"no"},()=>{},undefined,()=>assert.fail("worker created"));assert.equal(result.state,"failed");
});

test("guest output progress does not emit extra lifecycle states",async()=>{
  const events=[],phases=[];
  const w=worker(w=>queueMicrotask(()=>{
    w.onmessage({data:{kind:"progress",phase:"guest_output"}});
    w.onmessage({data:{kind:"result",result:good}});
  }));
  const result=await runExperiment(req,e=>events.push(e.state),undefined,()=>w,p=>phases.push(p));
  assert.deepEqual(events,["queued","running","succeeded"]);
  assert.deepEqual(phases,["guest_output"]);assert.equal(result.state,"succeeded");assert.equal(w.terminated,true);
});
