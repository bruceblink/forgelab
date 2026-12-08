import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import {ContractError,deriveTestEvidence,manifestCandidate,verifyBinding,validateEventShape,validateRegisteredResult} from "../validation.mjs";

const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url)));
const vectors=read("../vectors/g1-result-evidence-20261207.json");
const registry=read("../vectors/g1-candidate-20261207/registry.json");
const expected=read("../vectors/g1-candidate-20261207/expected.json");
const rawManifest=readFileSync(new URL("../vectors/g1-candidate-20261207/manifest.json",import.meta.url));
const candidate=await verifyBinding(rawManifest,registry);
const unbound=await manifestCandidate(rawManifest);
const clone=structuredClone;
const invalid=e=>e instanceof ContractError&&e.code==="RESULT_INVALID";
const cases=new Map(vectors.evidence_cases.map(v=>[v.id,v]));
const observe=v=>({raw:Uint8Array.from(Buffer.from(v.raw_hex,"hex")),ranges:clone(v.ranges),truncated:v.truncated});
const states=v=>registry.targets.map((package_,i)=>({package:package_,test_state:v.started[i]?"passed":"not_run",test_exit_code:v.started[i]?0:null}));
function output(v){return new TextDecoder("utf-8",{ignoreBOM:true}).decode(observe(v).raw)}
function setOutput(e,v){
  e.result.output=output(v);e.result.output_truncated=v.truncated;
  e.result.resource_measurements.output_bytes=v.raw_hex.length/2;e.result.checks=clone(v.checks);
  return e;
}
function error(e,reason,phase,code,state="failed"){
  e.state=state;Object.assign(e.result,{reason,failure_phase:phase,error_code:code});return e;
}
function result(v="E01"){return setOutput(clone(vectors.success_event),cases.get(v))}
async function check(e,obs=observe(cases.get("E01")),req=vectors.request,b=registry,c=candidate){
  return validateRegisteredResult(e,req,b,c,obs);
}
for(const v of vectors.evidence_cases)test("fixed raw evidence "+v.id,()=>{
  const o=observe(v);
  assert.deepEqual(deriveTestEvidence(registry,states(v),o.raw,o.ranges),
    {checks:v.checks,unknown:v.unknown,complete:v.complete});
});
test("fixed registered result matches exact identity and retained bytes",async()=>{
  const out=await check(clone(vectors.success_event));
  assert.deepEqual(out,{checks:cases.get("E01").checks,unknown:[],complete:true});
});
test("UTF-8 repair preserves retained byte count, CRLF and BOM",async()=>{
  const v=cases.get("E10"),e=result(v.id);
  assert.equal(e.result.output.charCodeAt(0),0xfeff);
  assert.ok(e.result.output.includes("\ufffd"));
  assert.notEqual(e.result.output.length,e.result.resource_measurements.output_bytes);
  assert.equal((await check(e,observe(v))).complete,true);
});
for(const id of ["E02","E03","E04","E05","E06","E07","E08","E09"])test("incomplete evidence "+id+" is not success",async()=>{
  const v=cases.get(id),e=result(id);
  // The actual test programs exited zero; the log evidence alone is incomplete.
  await assert.rejects(()=>check(e,observe(v)),invalid);
  error(e,"incomplete_acceptance","acceptance","CHECK_EVIDENCE");
  const got=await check(e,observe(v));
  assert.equal(got.complete,false);
  assert.deepEqual(got.unknown,v.unknown);
});
test("output truncation takes priority after all hard stages passed",async()=>{
  const v=cases.get("E13"),e=result(v.id);
  error(e,"incomplete_acceptance","acceptance","CHECK_EVIDENCE");
  await assert.rejects(()=>check(e,observe(v)),invalid);
  e.result.error_code="OUTPUT_TRUNCATED";
  await check(e,observe(v));
});
test("actual nonzero test exit takes priority over output truncation",async()=>{
  const v=cases.get("E14"),obs={...observe(v),truncated:true},e=result(v.id);
  e.result.output_truncated=true;e.result.exit_code=1;
  Object.assign(e.result.test_binaries[0],{test_state:"failed",test_exit_code:1});
  Object.assign(e.result.test_binaries[1],{test_state:"not_run",test_exit_code:null});
  error(e,"test_error","test","TEST_EXIT");
  await check(e,obs);
  const wrong=error(clone(e),"incomplete_acceptance","acceptance","OUTPUT_TRUNCATED");
  await assert.rejects(()=>check(wrong,obs),invalid);
  const signal=clone(e);signal.result.exit_code=-1;signal.result.test_binaries[0].test_exit_code=-1;
  signal.result.error_code="TEST_SIGNAL";await check(signal,obs);
  signal.result.error_code="TEST_EXIT";await assert.rejects(()=>check(signal,obs),invalid);
});
test("early Manifest failure keeps complete registered not_run arrays",async()=>{
  const v=cases.get("E11"),e=result(v.id),r=e.result;
  for(const k of ["manifest_sha256","module_path","source","toolchain","unkernel","artifact_sha256","base_module_sha256","effective_module_sha256"])delete r[k];
  r.toolchain_verified=false;r.exit_code=null;
  r.compile_units=r.compile_units.map(({id})=>({id,state:"not_run",exit_code:null}));
  r.test_binaries=r.test_binaries.map(({package:p})=>({package:p,link_state:"not_run",link_exit_code:null,test_state:"not_run",test_exit_code:null}));
  r.cleanup={guest_stop:"not_started",worker_terminate:"called"};
  error(e,"manifest_error","manifest","MANIFEST_DIGEST");
  await check(e,observe(v),vectors.request,registry,null);
  const missing=clone(e);missing.result.compile_units=[];
  // Shape validation alone cannot see the registry omission.
  validateEventShape(missing);
  await assert.rejects(()=>check(missing,observe(v),vectors.request,registry,null),invalid);
});
test("cleanup failure overrides a successful hard-stage result",async()=>{
  const e=result();error(e,"cleanup_error","cleanup","GUEST_STOP");
  e.result.cleanup.guest_stop="failed";e.result.cause_reason="accepted";
  await check(e);
  e.result.cleanup.worker_terminate="failed";
  await assert.rejects(()=>check(e),invalid);
  e.result.error_code="WORKER_TERMINATE";await check(e);
  delete e.result.cause_reason;await assert.rejects(()=>check(e),invalid);
});
test("an unconfirmed Guest stop is not a normal failure or cleanup failure",async()=>{
  const v=cases.get("E02"),e=result(v.id);
  error(e,"incomplete_acceptance","acceptance","CHECK_EVIDENCE");
  e.result.cleanup.guest_stop="unconfirmed";
  await assert.rejects(()=>check(e,observe(v)),invalid);
  error(e,"cancelled","cancel","ABORTED","cancelled");
  await check(e,observe(v));
  error(e,"cleanup_error","cleanup","GUEST_STOP");
  e.result.cause_reason="cancelled";
  await assert.rejects(()=>check(e,observe(v)),invalid);
});
test("cancel/deadline can report confirmed prefix only",async()=>{
  const v=cases.get("E12"),e=result(v.id);
  e.result.test_binaries[1].test_state="not_run";e.result.test_binaries[1].test_exit_code=null;
  e.result.cleanup.guest_stop="unconfirmed";
  error(e,"deadline_exceeded","deadline","DEADLINE","timeout");
  await check(e,observe(v));
  error(e,"cancelled","cancel","ABORTED","cancelled");
  await check(e,observe(v));
});
test("authorized edit binds the independently fixed effective digest",async()=>{
  const e=result(),req=clone(vectors.request);req.edits=[expected.edit];
  await assert.rejects(()=>check(e,observe(cases.get("E01")),req),invalid);
  e.result.effective_module_sha256=expected.effective_module_sha256;
  await check(e,observe(cases.get("E01")),req);
});
const mutations=[
 ["missing unit",e=>e.result.compile_units.pop()],
 ["missing target",e=>e.result.test_binaries.pop()],
 ["missing registered check",e=>e.result.checks.pop()],
 ["unknown compile unit",e=>e.result.compile_units[0].id="unknown"],
 ["wrong experiment",e=>e.experiment="other"],
 ["wrong revision",e=>e.revision="other"],
 ["wrong run ID",e=>e.run_id="other"],
 ["wrong Manifest digest",e=>e.result.manifest_sha256="0".repeat(64)],
 ["wrong module path",e=>e.result.module_path="example.invalid/other"],
 ["wrong source commit",e=>e.result.source.commit="3".repeat(40)],
 ["wrong artifact digest",e=>e.result.artifact_sha256="0".repeat(64)],
 ["wrong base digest",e=>e.result.base_module_sha256="0".repeat(64)],
 ["wrong effective digest",e=>e.result.effective_module_sha256="0".repeat(64)],
 ["wrong output bytes",e=>e.result.resource_measurements.output_bytes++],
 ["wrong raw output",e=>e.result.output+="\n"],
 ["missing PASS evidence disguised as passed",e=>e.result.checks[0].state="not_run"],
 ["old result alias",e=>e.result.source_sha256="0".repeat(64)],
 ["non-ASCII output over raw bound",e=>e.result.output="中".repeat(65537)],
 ["cleanup contradicts worker creation",e=>e.result.cleanup.worker_terminate="not_created"],
];
for(const [name,mutate] of mutations)test("registered result rejects "+name,async()=>{
  const e=result();mutate(e);
  if(["missing unit","missing target","missing registered check","wrong Manifest digest","wrong artifact digest","wrong base digest","wrong effective digest"].includes(name))
    validateEventShape(e); // exact regression: shape alone accepted this
  await assert.rejects(()=>check(e),invalid);
});
test("unbound, missing and substituted candidates rejected",async()=>{
  for(const c of [null,unbound,{...candidate}])await assert.rejects(()=>check(result(),observe(cases.get("E01")),vectors.request,registry,c),invalid);
  const b=clone(registry);b.units.pop();
  const e=result();e.result.compile_units.pop();
  await assert.rejects(()=>check(e,observe(cases.get("E01")),vectors.request,b),invalid);
});
const badRanges=[
 ["missing",a=>a.pop()],
 ["duplicate",a=>a.push(clone(a[0]))],
 ["overlap",a=>a[1].start=a[0].end-1],
 ["reversed",a=>a.reverse()],
 ["negative start",a=>a[0].start=-1],
 ["backwards range",a=>a[0].end=a[0].start-1],
 ["fractional start",a=>a[0].start+=0.5],
 ["outside retained bytes",a=>a[1].end+=1],
 ["unknown target",a=>a[0].package="other"],
 ["unknown field",a=>a[0].source="compile"],
];
for(const [name,mutate] of badRanges)test("reject malformed range: "+name,async()=>{
  const o=observe(cases.get("E01"));mutate(o.ranges);
  await assert.rejects(()=>check(result(),o),invalid);
});
test("reject a range assigned to an unstarted target",()=>{
  const v=cases.get("E01"),o=observe(v),t=states(v);
  t[1].test_state="not_run";t[1].test_exit_code=null;
  assert.throws(()=>deriveTestEvidence(registry,t,o.raw,o.ranges),invalid);
});
test("compile output outside target ranges cannot fill a missing check",async()=>{
  const v=cases.get("E02"),e=result(v.id);
  e.result.checks=clone(vectors.success_event.result.checks);
  // All public shape predicates pass; raw evidence binding must fail.
  validateEventShape(e);
  await assert.rejects(()=>check(e,observe(v)),invalid);
});
test("last confirmed exit and phase ordering are not inferred from PASS",async()=>{
  const v=cases.get("E12"),e=result(v.id);
  e.result.test_binaries[1].test_state="not_run";e.result.test_binaries[1].test_exit_code=null;
  e.result.cleanup.guest_stop="unconfirmed";
  error(e,"cancelled","cancel","ABORTED","cancelled");
  e.result.exit_code=null;await assert.rejects(()=>check(e,observe(v)),invalid);
  e.result.exit_code=0;
  e.result.compile_units[0]={id:e.result.compile_units[0].id,state:"not_run",exit_code:null};
  await assert.rejects(()=>check(e,observe(v)),invalid);
});
test("exact retained output cap: 65536 allowed, 65537 rejected",()=>{
  const t=states(cases.get("E11"));
  assert.equal(deriveTestEvidence(registry,t,new Uint8Array(65536),[]).complete,false);
  assert.throws(()=>deriveTestEvidence(registry,t,new Uint8Array(65537),[]),invalid);
});

test("successful phase evidence cannot be relabelled as an earlier failure",async()=>{
  for(const [reason,phase,code] of [
    ["manifest_error","manifest","MANIFEST_DIGEST"],
    ["artifact_error","artifact","ARTIFACT_DIGEST"],
    ["dependency_error","dependency","TOOLCHAIN_MISMATCH"],
    ["start_error","guest_start","GUEST_START"],
    ["compile_error","compile","COMPILE_EXIT"],
    ["link_error","link","LINK_EXIT"],
    ["start_error","test","TEST_START"]
  ]){
    await assert.rejects(()=>check(error(result(),reason,phase,code)),invalid);
  }
});
test("confirmed compile failure retains only the executed DAG prefix",async()=>{
  const v=cases.get("E11"),e=result(v.id),r=e.result;
  r.exit_code=null;
  const first=candidate.order[0];
  r.compile_units=r.compile_units.map(({id})=>({id,state:id===first?"failed":"not_run",exit_code:id===first?1:null}));
  r.test_binaries=r.test_binaries.map(({package:p})=>({package:p,link_state:"not_run",link_exit_code:null,test_state:"not_run",test_exit_code:null}));
  error(e,"compile_error","compile","COMPILE_EXIT");
  await check(e,observe(v));
  const next=r.compile_units.find(u=>u.id===candidate.order[1]);
  Object.assign(next,{state:"compiled",exit_code:0,sha256:"a".repeat(64)});
  await assert.rejects(()=>check(e,observe(v)),invalid);
});
test("confirmed link failure preserves compiled units and no test exit",async()=>{
  const v=cases.get("E11"),e=result(v.id),r=e.result;
  r.exit_code=null;
  r.test_binaries=r.test_binaries.map(({package:p},i)=>({package:p,link_state:i===0?"failed":"not_run",link_exit_code:i===0?1:null,test_state:"not_run",test_exit_code:null}));
  error(e,"link_error","link","LINK_EXIT");
  await check(e,observe(v));
  r.test_binaries[0].link_state="not_run";r.test_binaries[0].link_exit_code=null;
  await assert.rejects(()=>check(e,observe(v)),invalid);
});

// PR #39 P1: failure codes must agree with confirmed process exit evidence.
function failedStage(phase,code,exit){
  const v=cases.get("E11"),e=result(v.id),r=e.result;
  r.exit_code=null;
  if(phase==="compile"){
    const first=candidate.order[0];
    r.compile_units=r.compile_units.map(({id})=>({id,state:id===first?"failed":"not_run",exit_code:id===first?exit:null}));
    r.test_binaries=r.test_binaries.map(({package:p})=>({package:p,link_state:"not_run",link_exit_code:null,test_state:"not_run",test_exit_code:null}));
  }else{
    r.test_binaries=r.test_binaries.map(({package:p},i)=>({package:p,link_state:i===0?"failed":"not_run",link_exit_code:i===0?exit:null,test_state:"not_run",test_exit_code:null}));
  }
  error(e,phase+"_error",phase,code);
  return {e,obs:observe(v)};
}
for(const phase of ["compile","link"]){
  const prefix=phase.toUpperCase();
  for(const exit of [null,0]){
    test(prefix+"_EXIT rejects unconfirmed or zero exit "+exit,async()=>{
      const {e,obs}=failedStage(phase,prefix+"_EXIT",exit);
      validateEventShape(e); // shape alone cannot establish the failure mapping
      await assert.rejects(()=>check(e,obs),invalid);
    });
  }
  for(const exit of [-1,1,73]){
    test(prefix+"_EXIT accepts confirmed nonzero or signal exit "+exit,async()=>{
      const {e,obs}=failedStage(phase,prefix+"_EXIT",exit);
      await check(e,obs);
    });
  }
  test(prefix+"_START accepts unstarted null exit",async()=>{
    const {e,obs}=failedStage(phase,prefix+"_START",null);
    await check(e,obs);
  });
  for(const exit of [null,0]){
    test(prefix+"_ARTIFACT preserves missing or zero exit "+exit,async()=>{
      const {e,obs}=failedStage(phase,prefix+"_ARTIFACT",exit);
      await check(e,obs);
    });
  }
}

// PR #39 post-merge P1: syntax rejection precedes the rejected unit's compile.
// The contract also permits global source preflight before any unit starts.
test("COMPILE_SYNTAX rejects a fully compiled module",async()=>{
  const v=cases.get("E11"),e=result(v.id),r=e.result;
  r.exit_code=null;
  r.test_binaries=r.test_binaries.map(({package:p})=>({package:p,link_state:"not_run",link_exit_code:null,test_state:"not_run",test_exit_code:null}));
  error(e,"compile_error","compile","COMPILE_SYNTAX");
  validateEventShape(e);
  await assert.rejects(()=>check(e,observe(v)),invalid);
});
test("COMPILE_SYNTAX allows global preflight with no compile exit",async()=>{
  const {e,obs}=failedStage("compile","COMPILE_SYNTAX",null);
  e.result.compile_units=e.result.compile_units.map(({id})=>({id,state:"not_run",exit_code:null}));
  delete e.result.effective_module_sha256;
  await check(e,obs);
});
test("COMPILE_SYNTAX rejects an observed nonzero compile exit",async()=>{
  const {e,obs}=failedStage("compile","COMPILE_SYNTAX",1);
  await assert.rejects(()=>check(e,obs),invalid);
});
test("COMPILE_SYNTAX allows a failed source preflight unit with no exit",async()=>{
  const {e,obs}=failedStage("compile","COMPILE_SYNTAX",null);
  await check(e,obs);
});

test("COMPILE_SYNTAX cannot claim source preflight without verified input",async()=>{
  const {e,obs}=failedStage("compile","COMPILE_SYNTAX",null),r=e.result;
  r.compile_units=r.compile_units.map(({id})=>({id,state:"not_run",exit_code:null}));
  r.toolchain_verified=false;
  delete r.base_module_sha256;
  delete r.effective_module_sha256;
  await assert.rejects(()=>check(e,obs),invalid);
});
test("cleanup cannot hide compile failure after all units compiled",async()=>{
  const v=cases.get("E11"),e=result(v.id),r=e.result;
  r.exit_code=null;
  r.test_binaries=r.test_binaries.map(({package:p})=>({package:p,link_state:"not_run",link_exit_code:null,test_state:"not_run",test_exit_code:null}));
  error(e,"cleanup_error","cleanup","GUEST_STOP");
  r.cause_reason="compile_error";r.cleanup.guest_stop="failed";
  await assert.rejects(()=>check(e,observe(v)),invalid);
});
