// Deterministic lifecycle/evidence tests of the actual G4 supervisor.
// Fixed G1 synthetic corpus is used only for transport and result semantics.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createSupervisor} from "../src/runtime/supervisor.mjs";
import {runVerifiedGuest} from "../src/runtime/verified-guest.mjs";
import {verifyBinding,verifyArtifact,moduleDigest,validateRegisteredResult,validateEventShape,ContractError}
  from "../../runner/contract/validation.mjs";

const read=p=>readFileSync(new URL("../../runner/contract/vectors/"+p,import.meta.url));
const json=p=>JSON.parse(read(p));
const manifest=Uint8Array.from(read("g1-candidate-20261207/manifest.json"));
const registry=json("g1-candidate-20261207/registry.json");
const packed=json("g1-candidate-20261207/bundle.json");
const vectors=json("g1-result-evidence-20261207.json");
const request=vectors.request;
const chunks=()=>packed.chunks.map((x,index)=>({index,data:Uint8Array.from(Buffer.from(x,"base64"))}));
const candidate=await verifyBinding(manifest,registry);
const verified=await verifyArtifact(candidate,chunks());
const base=verified.baseModuleSha256;
const success=vectors.success_event.result;
const checks=vectors.evidence_cases.find(v=>v.id==="E01");
const evidenceBytes=Uint8Array.from(Buffer.from(checks.raw_hex,"hex"));
const schedule=[...verified.order.map(id=>({phase:"compile",id})),
  ...registry.targets.map(id=>({phase:"link",id})),...registry.targets.map(id=>({phase:"test",id}))];
const unitHash=success.compile_units[0].sha256, targetHash=success.test_binaries[0].sha256;
const clone=structuredClone;
const turn=()=>new Promise(r=>setImmediate(r));
function deferred(){let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}}

function harness(options={}){
  let time=0,timer,created=0,terminated=0;
  const ready=deferred(),events=[],phases=[];
  const worker={
    onmessage:null,onerror:null,onmessageerror:null,
    postMessage(data){this.command=data;ready.resolve(data)},
    terminate(){terminated++;time+=options.terminateDelayMs??0;if(options.terminateThrows)throw Error("terminate failure")}
  };
  const supervisor=createSupervisor({
    registry:options.registry??[registry],
    readManifest:options.readManifest??(async()=>manifest.slice()),
    readChunks:options.readChunks??(async()=>chunks()),
    createWorker:()=>{created++;if(options.createThrows)throw Error("factory failure");return worker},
    now:()=>time,setTimer:(fn,ms)=>{timer={fn,ms};return timer},clearTimer:()=>{timer=undefined}
  });
  return {
    supervisor,worker,events,phases,ready:ready.promise,
    run:(req=clone(request),signal)=>supervisor.run(req,e=>events.push(e),signal,p=>phases.push(p)),
    send:msg=>worker.onmessage?.({data:msg}),
    get created(){return created},get terminated(){return terminated},
    get timer(){return timer},setTime:n=>{time=n},fire:()=>{const f=timer?.fn;timer=undefined;f?.()}
  };
}
function boot(h,effective=base){
  h.send({kind:"guest_starting"});
  h.send({kind:"workspace",base_module_sha256:base,effective_module_sha256:effective});
}
const start=(h,step)=>h.send({kind:"stage_start",...step});
function end(h,step,exit=0,hash=step.phase==="compile"?unitHash:step.phase==="link"?targetHash:undefined){
  h.send({kind:"stage_end",...step,exit_code:exit,...(hash!==undefined?{sha256:hash}:{})});
}
function done(h,raw=new Uint8Array(),ranges=[],truncated=false,state="stopped"){
  h.send({kind:"guest_stop",state});
  h.send({kind:"done",raw,ranges,truncated});
}
function output(h,b){h.send({kind:"output",data:b})}
function replay(h,{vector=checks,failedTest=false,stop="stopped",drop=false,doneNow=true,effective=base}={}){
  boot(h,effective);
  const raw=Uint8Array.from(Buffer.from(vector.raw_hex,"hex"));
  const ranges=vector.ranges;
  let prefixSent=false;
  for(const step of schedule){
    start(h,step);
    if(!prefixSent){
      output(h,raw.slice(0,ranges[0]?.start??0));prefixSent=true;
    }
    if(step.phase==="test"){
      const r=ranges.find(x=>x.package===step.id);
      assert(r);
      output(h,raw.slice(r.start,r.end));
      if(drop)h.send({kind:"output_lost"});
      end(h,step,failedTest?1:0);
      if(failedTest)break;
    }else end(h,step);
  }
  if(doneNow)done(h,raw,ranges,drop,stop);
}
function terminal(h,state,code){
  const e=h.events.at(-1);assert.equal(e.state,state);
  if(code)assert.equal(e.result?.error_code??e.error?.error_code,code);
  assert.equal(h.events.filter(e=>!["queued","running"].includes(e.state)).length,1);
  validateEventShape(e);return e;
}
async function begin(h,req=clone(request),signal){
  const run=h.run(req,signal);
  await h.ready;
  assert(h.worker.command);
  return {run};
}
async function verify(e,req=request,raw=new Uint8Array(),ranges=[],truncated=false,c=candidate){
  return validateRegisteredResult(e,req,registry,c,{raw,ranges,truncated});
}

test("fixed G1 raw evidence: actual supervisor derives acceptance, terminates before emission",async()=>{
  const h=harness(),{run}=await begin(h);
  assert.equal(h.worker.command.kind,"run");
  assert.deepEqual(h.worker.command.request,request);
  replay(h);
  const e=await run;
  assert.equal(h.terminated,1);assert.equal(h.created,1);assert(!h.supervisor.active);
  assert.deepEqual(h.events.map(e=>e.state),["queued","running","succeeded"]);
  assert.equal(e.result.reason,"accepted");
  assert.equal(e.result.output,success.output);
  assert.deepEqual(e.result.checks,success.checks);
  assert.deepEqual(e.result.compile_units,success.compile_units);
  assert.deepEqual(e.result.test_binaries,success.test_binaries);
  assert.deepEqual(e.result.cleanup,{guest_stop:"stopped",worker_terminate:"called"});
  await verify(e,request,evidenceBytes,checks.ranges);
});
test("terminal duration includes Worker termination on success and explicit cleanup failure",async()=>{
  for(const terminateThrows of [false,true]){
    const h=harness({terminateDelayMs:75,terminateThrows}),{run}=await begin(h);
    h.setTime(125);replay(h);
    const e=await run;
    assert.equal(e.result.duration_ms,200);
    assert.equal(e.state,terminateThrows?"failed":"succeeded");
    if(terminateThrows){
      assert.equal(e.result.error_code,"WORKER_TERMINATE");
      assert.equal(e.result.cause_reason,"accepted");
    }else assert.equal(e.result.reason,"accepted");
    assert.equal(h.terminated,1);
  }
});

test("queued callback time is excluded from running deadline and elapsed duration",async()=>{
  const h=harness();
  const run=h.supervisor.run(clone(request),event=>{
    h.events.push(event);
    if(event.state==="queued")h.setTime(400);
  });
  await h.ready;
  assert.equal(h.timer.ms,request.timeout_ms);
  h.setTime(400+request.timeout_ms-1);h.fire();
  assert.equal(h.timer.ms,1);
  assert.equal(h.terminated,0);
  h.setTime(400+request.timeout_ms);h.fire();
  const e=await run;
  assert.equal(e.result.duration_ms,request.timeout_ms);
  terminal(h,"timeout","DEADLINE");
});

test("invalid request classes preserve v2 error priority and never construct Worker",async()=>{
  for(const [req,code] of [
    [{run_id:"r",experiment:request.experiment,revision:request.revision,timeout_ms:1000},"REQUEST_SCHEMA"],
    [{...request,contract_version:1},"CONTRACT_VERSION"],
    [{...request,revision:"missing"},"UNKNOWN_EXPERIMENT"],
    [{...request,timeout_ms:999},"TIMEOUT_LIMIT"],
    [{...request,edits:[{path:"src/go.mod",source:"x"}]},"EDIT_PATH"],
    [{...request,edits:[{path:registry.editable_files[0],source:"x"},{path:registry.editable_files[0],source:"y"}]},"EDIT_DUPLICATE"],
    [{...request,edits:[{path:registry.editable_files[0],source:"中".repeat(21846)}]},"EDIT_LIMIT"]
  ]){
    const h=harness(),e=await h.run(req);assert.equal(h.created,0);
    assert.equal(e.error.error_code,code);assert(!e.result);terminal(h,"failed",code);
  }
});
test("malformed Unicode in any request identity returns exactly one canonical rejection",async()=>{
  const high=String.fromCharCode(0xd800),low=String.fromCharCode(0xdc00);
  for(const field of ["run_id","experiment","revision"]){
    for(const invalid of [high,low,"prefix"+high+"suffix"]){
      const req={...clone(request),run_id:"valid-"+String.fromCodePoint(0x1f600),[field]:invalid};
      const h=harness(),e=await h.run(req);
      assert.deepEqual(e,{
        contract_version:2,run_id:field==="run_id"?"":req.run_id,
        experiment:field==="experiment"?"":req.experiment,
        revision:field==="revision"?"":req.revision,
        state:"failed",message:"REQUEST_SCHEMA",
        error:{reason:"request_error",error_code:"REQUEST_SCHEMA"}
      });
      assert.deepEqual(h.events,[e]);
      assert.equal(h.created,0);assert.equal(h.terminated,0);
      assert.equal(h.supervisor.active,false);
      validateEventShape(e);
    }
  }
});

test("single active run reserves admission before async loader and allows fresh run",async()=>{
  const h=harness(),{run}=await begin(h);
  const busy=await h.supervisor.run({...request,run_id:"other"},()=>{});
  assert.equal(busy.error.error_code,"RUN_BUSY");assert.equal(h.created,1);
  const invalid=await h.supervisor.run({...request,run_id:"other",timeout_ms:999});
  assert.equal(invalid.error.error_code,"TIMEOUT_LIMIT");
  replay(h);assert.equal((await run).state,"succeeded");
  const fresh=h.run({...request,run_id:"next"});
  while(h.created<2||h.worker.command?.request.run_id!=="next")await turn();
  replay(h);assert.equal((await fresh).state,"succeeded");assert.equal(h.terminated,2);
});
test("already aborted request never creates a Worker",async()=>{
  const h=harness(),a=new AbortController();a.abort();
  const e=await h.run(clone(request),a.signal);
  assert.equal(h.created,0);assert.equal(e.result.cleanup.worker_terminate,"not_created");
  assert.equal(e.result.cleanup.guest_stop,"not_started");terminal(h,"cancelled","ABORTED");
  await verify(e,request,new Uint8Array(),[],false,null);
});
test("abort while input loading terminates exactly once and late input cannot start Guest",async()=>{
  const deferredManifest=deferred(),seen=deferred(),a=new AbortController();
  const h=harness({readManifest:async(_b,signal)=>{seen.resolve(signal);return deferredManifest.promise}});
  const run=h.run(clone(request),a.signal);
  const signal=await seen.promise;a.abort();
  const e=await run;assert(signal.aborted);assert.equal(e.result.cleanup.worker_terminate,"called");
  deferredManifest.resolve(manifest);await turn();await turn();
  assert.equal(h.worker.command,undefined);assert.equal(h.terminated,1);terminal(h,"cancelled","ABORTED");
});
test("deadline early wake does not fake timeout; actual elapsed deadline terminates",async()=>{
  const h=harness(),{run}=await begin(h);
  h.setTime(request.timeout_ms-1);h.fire();
  assert.equal(h.timer.ms,1);assert.equal(h.terminated,0);
  h.setTime(request.timeout_ms);h.fire();
  const e=await run;terminal(h,"timeout","DEADLINE");assert.equal(e.result.duration_ms,request.timeout_ms);
  assert.equal(h.terminated,1);
});
test("same observation cancel wins deadline",async()=>{
  const h=harness(),a=new AbortController(),{run}=await begin(h,clone(request),a.signal);
  h.setTime(request.timeout_ms);a.abort();h.fire();
  await run;terminal(h,"cancelled","ABORTED");assert.equal(h.terminated,1);
});
test("cancel during confirmed test preserves interrupted stage and retained raw range",async()=>{
  const h=harness(),a=new AbortController(),{run}=await begin(h,clone(request),a.signal);
  boot(h);
  for(const step of schedule){
    start(h,step);
    if(step.phase==="test")break;
    end(h,step);
  }
  const bytes=new TextEncoder().encode("--- PASS: TestExternal (0.00s)\n");
  output(h,bytes);const late=h.worker.onmessage;a.abort();
  const e=await run;
  assert.equal(e.result.test_binaries[0].test_state,"interrupted");
  assert.equal(e.result.test_binaries[0].test_exit_code,null);
  assert.equal(e.result.cleanup.guest_stop,"unconfirmed");
  assert.equal(e.result.checks[0].state,"passed");
  late({data:{kind:"done",raw:bytes,ranges:[],truncated:false}});
  terminal(h,"cancelled","ABORTED");
  await verify(e,request,bytes,[{package:registry.targets[0],start:0,end:bytes.length}]);
});
test("actual Worker factory throw does not claim cleanup or a process exit",async()=>{
  const h=harness({createThrows:true}),e=await h.run();
  terminal(h,"failed","GUEST_START");
  assert.equal(e.result.exit_code,null);assert.equal(e.result.cleanup.worker_terminate,"not_created");
});
test("missing raw Manifest fails before dispatch",async()=>{
  const h=harness({readManifest:async()=>{throw Error("missing")}}),e=await h.run();
  terminal(h,"failed","MANIFEST_UNAVAILABLE");assert.equal(h.worker.command,undefined);
  assert(!Object.hasOwn(e.result,"manifest_sha256"));assert.equal(h.terminated,1);
});
test("unbound Manifest digest wins before any chunk read",async()=>{
  let loaded=false;
  const changed=JSON.parse(new TextDecoder().decode(manifest));changed.revision="bad";
  const h=harness({readManifest:async()=>new TextEncoder().encode(JSON.stringify(changed)),
    readChunks:async()=>{loaded=true;return chunks()}});
  const e=await h.run();terminal(h,"failed","MANIFEST_DIGEST");assert(!loaded);assert(!e.result.artifact_sha256);
});
test("actual artifact tamper fails before dispatch with manifest provenance only",async()=>{
  const h=harness({readChunks:async()=>{const x=chunks();x[0].data[0]^=1;return x}});
  const e=await h.run();terminal(h,"failed","ARTIFACT_DIGEST");
  assert(e.result.manifest_sha256);assert(!e.result.artifact_sha256);assert(!h.worker.command);
});
test("registry/request mutations after admission do not change dispatched bytes or binding",async()=>{
  const b=clone(registry),req=clone(request),hold=deferred(),entered=deferred();
  const h=harness({registry:[b],readManifest:async()=>{entered.resolve();return hold.promise}});
  const run=h.run(req);
  await entered.promise;
  b.manifest_sha256="0".repeat(64);req.edits.push({path:"src/go.mod",source:"bad"});
  hold.resolve(manifest);
  await h.ready;
  assert.equal(h.worker.command.binding.manifest_sha256,registry.manifest_sha256);
  assert.deepEqual(h.worker.command.request.edits,[]);
  replay(h);assert.equal((await run).state,"succeeded");
});
test("invalid or out-of-order internal observations fail closed",async()=>{
  for(const msg of [{kind:"accepted"},{kind:"output",data:new Uint8Array([1])},
    {kind:"stage_start",phase:"test",id:registry.targets[0]},
    {kind:"workspace",base_module_sha256:base,effective_module_sha256:base}]){
    const h=harness(),{run}=await begin(h);
    h.send(msg);const e=await run;terminal(h,"failed","RESULT_INVALID");
    assert.equal(h.terminated,1);assert(e.result.compile_units.every(x=>x.state==="not_run"));
  }
});
test("Worker lost after confirmed compile start keeps interrupted evidence",async()=>{
  const h=harness(),{run}=await begin(h);boot(h);start(h,schedule[0]);
  h.worker.onerror({preventDefault(){}});const e=await run;
  terminal(h,"failed","WORKER_LOST");
  assert.equal(e.result.compile_units.find(x=>x.id===schedule[0].id).state,"interrupted");
  assert.equal(e.result.cleanup.guest_stop,"unconfirmed");assert.equal(h.terminated,1);
});
test("actual nonzero compile exit and zero exit with missing archive are distinct",async()=>{
  for(const [exit,code] of [[1,"COMPILE_EXIT"],[0,"COMPILE_ARTIFACT"]]){
    const h=harness(),{run}=await begin(h);boot(h);start(h,schedule[0]);
    h.send({kind:"stage_end",...schedule[0],exit_code:exit});done(h);
    const e=await run;terminal(h,"failed",code);
    const u=e.result.compile_units.find(x=>x.id===schedule[0].id);
    assert.equal(u.exit_code,exit);assert.equal(u.state,"failed");assert(!u.sha256);
    assert.equal(e.result.exit_code,null);
  }
});
test("missing test spawn is TEST_START, not a nonzero exit",async()=>{
  const h=harness(),{run}=await begin(h);boot(h);
  for(const step of schedule){
    if(step.phase==="test"){h.send({kind:"stage_end",...step,exit_code:null});break}
    start(h,step);end(h,step);
  }
  done(h);const e=await run;terminal(h,"failed","TEST_START");
  assert.equal(e.result.test_binaries[0].test_exit_code,null);
});
test("actual nonzero test exit outranks incomplete evidence and truncation",async()=>{
  const h=harness(),{run}=await begin(h);
  const v=vectors.evidence_cases.find(x=>x.id==="E14");
  replay(h,{vector:v,failedTest:true,drop:true});
  const e=await run;terminal(h,"failed","TEST_EXIT");
  assert.equal(e.result.exit_code,1);assert(e.result.output_truncated);
  assert.equal(e.result.test_binaries[1].test_state,"not_run");
});
test("zero hard-stage exits but missing checks cannot become accepted",async()=>{
  const h=harness(),{run}=await begin(h);
  const v=vectors.evidence_cases.find(x=>x.id==="E02");
  replay(h,{vector:v});await run;terminal(h,"failed","CHECK_EVIDENCE");
});
test("output loss with zero exits overrides check acceptance",async()=>{
  const h=harness(),{run}=await begin(h);
  replay(h,{drop:true});const e=await run;terminal(h,"failed","OUTPUT_TRUNCATED");
  assert(e.result.output_truncated);assert.equal(e.result.exit_code,0);
});
test("raw output budget preserves prefix and reports overflow",async()=>{
  const h=harness(),{run}=await begin(h);
  boot(h);start(h,schedule[0]);
  output(h,new Uint8Array(65536).fill(65));output(h,new Uint8Array([66]));
  h.send({kind:"stage_end",...schedule[0],exit_code:1});
  done(h,new Uint8Array(65536).fill(65),[],true);
  const e=await run;terminal(h,"failed","COMPILE_EXIT");
  assert.equal(e.result.output.length,65536);assert(e.result.output_truncated);
});
test("explicit Guest stop failure overrides accepted and preserves cause",async()=>{
  const h=harness(),{run}=await begin(h);replay(h,{stop:"failed"});
  const e=await run;terminal(h,"failed","GUEST_STOP");
  assert.equal(e.result.cause_reason,"accepted");assert.equal(e.result.cleanup.guest_stop,"failed");
});
test("explicit Worker terminate failure overrides Guest stop failure, retains both",async()=>{
  const h=harness({terminateThrows:true}),{run}=await begin(h);replay(h,{stop:"failed"});
  const e=await run;terminal(h,"failed","WORKER_TERMINATE");
  assert.equal(e.result.cause_reason,"accepted");
  assert.deepEqual(e.result.cleanup,{guest_stop:"failed",worker_terminate:"failed"});
});
test("contradictory final raw output cannot synthesize success",async()=>{
  const h=harness(),{run}=await begin(h);replay(h,{doneNow:false});
  done(h,new Uint8Array(),checks.ranges);
  const e=await run;terminal(h,"failed","RESULT_INVALID");
  assert.equal(h.terminated,1);
});
test("final validation is interruptible; cancel before accepted overrides result",async()=>{
  const h=harness(),a=new AbortController(),{run}=await begin(h,clone(request),a.signal);
  replay(h);a.abort();
  const e=await run;terminal(h,"cancelled","ABORTED");
  assert.equal(e.result.cleanup.guest_stop,"stopped");
});
test("duplicate final message before latch is a contradiction",async()=>{
  const h=harness(),{run}=await begin(h);replay(h);
  h.send({kind:"done",raw:evidenceBytes,ranges:checks.ranges,truncated:false});
  await run;terminal(h,"failed","RESULT_INVALID");assert.equal(h.terminated,1);
});
test("preflight verified edit projection does not imply actual Guest edit admission",async()=>{
  const req={...request,edits:[{path:registry.editable_files[0],source:"package app\n"}]};
  const h=harness(),{run}=await begin(h,req);
  h.send({kind:"guest_starting"});h.send({kind:"preflight_failure",code:"EDIT_CONSTRAINT"});done(h);
  const e=await run;terminal(h,"failed","EDIT_CONSTRAINT");
  assert(!e.result.effective_module_sha256);assert(!e.result.toolchain_verified);
  assert.notEqual(await moduleDigest(candidate,req.edits),base);
});

// Cancellation boundary uses a real native gzip decoder with a test-only
// completion barrier. No fake decoder or simulated Guest result is used.
function observeNativeDecoder(){
  const Native=globalThis.DecompressionStream,entered=deferred(),release=deferred(),records=[];
  let held=false;
  class ObservedDecoder{
    constructor(format){
      const native=new Native(format),readable=native.readable,writable=native.writable;
      const record={readable,writable,writes:0,activeWrites:0,readerReleases:0,writerReleases:0,readableCancels:0};
      records.push(record);
      const getReader=readable.getReader.bind(readable),getWriter=writable.getWriter.bind(writable);
      readable.getReader=(...args)=>{
        const reader=getReader(...args),cancel=reader.cancel.bind(reader),unlock=reader.releaseLock.bind(reader);
        reader.cancel=(...a)=>{record.readableCancels++;return cancel(...a)};
        reader.releaseLock=()=>{record.readerReleases++;return unlock()};
        return reader;
      };
      writable.getWriter=(...args)=>{
        const writer=getWriter(...args),write=writer.write.bind(writer),unlock=writer.releaseLock.bind(writer);
        writer.write=async(...a)=>{
          record.writes++;record.activeWrites++;
          try{
            const completed=await write(...a);
            if(!held){held=true;entered.resolve();await release.promise}
            return completed;
          }finally{record.activeWrites--}
        };
        writer.releaseLock=()=>{record.writerReleases++;return unlock()};
        return writer;
      };
      this.readable=readable;this.writable=writable;
    }
  }
  globalThis.DecompressionStream=ObservedDecoder;
  return {entered:entered.promise,release:()=>release.resolve(),records,restore(){release.resolve();globalThis.DecompressionStream=Native}};
}
function assertDecoderClosed(record){
  assert.equal(record.readableCancels,0,"no unsafe native readable cancellation");
  assert.equal(record.activeWrites,0,"native write still in flight");
  assert.equal(record.readerReleases,1);
  assert.equal(record.writerReleases,1);
  assert.equal(record.readable.locked,false);
  assert.equal(record.writable.locked,false);
}

test("artifact verifier aborts during actual gzip write, closes both locks, and returns no bytes",async()=>{
  const trace=observeNativeDecoder(),a=new AbortController();
  try{
    const p=verifyArtifact(candidate,chunks(),{signal:a.signal});
    // Attach the rejection observation before requesting abort.
    const rejection=assert.rejects(p,{name:"AbortError"});
    await trace.entered;
    a.abort();
    const record=trace.records[0];
    assert.equal(record.activeWrites,1);
    trace.release();
    await rejection;
    assertDecoderClosed(record);
    const retry=await verifyArtifact(candidate,chunks());
    assert.equal(retry.artifactSha256,verified.artifactSha256);
    assertDecoderClosed(trace.records[1]);
  }finally{trace.restore()}
});

for(const kind of ["cancel","deadline"]){
  test(kind+" while verifying artifact retains the single admission until native cleanup",async()=>{
    const trace=observeNativeDecoder(),a=new AbortController(),h=harness();
    try{
      const run=h.run(clone(request),a.signal);
      await trace.entered;
      const record=trace.records[0],writesAtCancellation=record.writes;
      if(kind==="cancel")a.abort();
      else{h.setTime(request.timeout_ms);h.fire()}
      // Terminal is latched and Worker termination attempted, but no public
      // terminal or second admission may occur until the real decoder closes.
      await turn();
      assert.equal(h.terminated,1);
      assert.equal(h.created,1);
      assert.equal(h.supervisor.active,true);
      assert.equal(h.worker.command,undefined);
      assert.deepEqual(h.events.map(e=>e.state),["queued","running"]);
      const denied=await h.supervisor.run({...request,run_id:"during-closure"});
      assert.equal(denied.error.error_code,"RUN_BUSY");
      // Decoder closure delays terminal publication after the latch.
      const deliveryTime=kind==="cancel"?250:request.timeout_ms+250;
      h.setTime(deliveryTime);
      trace.release();
      const e=await run;
      assert.equal(e.result.duration_ms,deliveryTime,"duration includes actual closure before terminal publication");
      assertDecoderClosed(record);
      assert.equal(record.writes,writesAtCancellation,"new compressed input after cancellation");
      assert.equal(e.result.artifact_sha256,undefined);
      assert.equal(e.result.cleanup.guest_stop,"not_started");
      assert.equal(e.result.cleanup.worker_terminate,"called");
      assert.equal(h.supervisor.active,false);
      terminal(h,kind==="cancel"?"cancelled":"timeout",kind==="cancel"?"ABORTED":"DEADLINE");
      const fresh=h.run({...request,run_id:"fresh-after-closure"});
      while(h.created<2||h.worker.command?.request.run_id!=="fresh-after-closure")await turn();
      replay(h);
      assert.equal((await fresh).state,"succeeded");
      assert.equal(h.terminated,2);
      assertDecoderClosed(trace.records[1]);
    }finally{trace.restore()}
  });
}

// Fixed Registry admission is an independent Worker-side boundary. These
// negative cases must not reach artifact validation or any Guest/SDK call.
test("Worker rejects unknown and contradictory dispatch before loading kernel",async()=>{
  const cases=[
    {request:{...request,experiment:"not-registered"},binding:{...registry,experiment:"not-registered"}},
    {request:clone(request),binding:{...registry,unexpected:true}},
    {request:clone(request),binding:{...registry,manifest_sha256:"0".repeat(64)}},
    {request:clone(request),binding:{...registry,limits:{...registry.limits,timeout_ms:1000}}},
    {request:clone(request),binding:undefined},
    {request:{...request,contract_version:1},binding:clone(registry)}
  ];
  for(const input of cases){
    const events=[],calls=[];
    const forbidden=async()=>{calls.push("unexpected SDK call");throw Error("unexpected SDK call")};
    await runVerifiedGuest({kind:"run",...input,manifest:null,chunks:[]},{
      registry:[registry],createKernel:forbidden,checkSupport:forbidden,readKernel:forbidden,emit:e=>events.push(e)
    });
    assert.deepEqual(calls,[]);
    assert.deepEqual(events,[{kind:"preflight_failure",code:"RESULT_INVALID"},
      {kind:"done",raw:new Uint8Array(),ranges:[],truncated:false}]);
  }
});
test("Host records Worker Registry rejection without Guest or stage evidence",async()=>{
  const h=harness(),{run}=await begin(h);
  h.send({kind:"preflight_failure",code:"RESULT_INVALID"});
  h.send({kind:"done",raw:new Uint8Array(),ranges:[],truncated:false});
  const e=await run;
  terminal(h,"failed","RESULT_INVALID");
  assert.equal(e.result.cleanup.guest_stop,"not_started");
  assert.equal(e.result.toolchain_verified,false);
  assert(e.result.compile_units.every(u=>u.state==="not_run"));
  assert.equal(e.result.exit_code,null);
  assert.equal(h.terminated,1);
});
