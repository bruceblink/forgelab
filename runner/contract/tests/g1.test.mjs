import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import {
  parseManifestBytes,canonical,sha256,manifestCandidate,verifyBinding,
  verifyRecipes,moduleDigest,validateRequest,errorFor,validateEventShape,ContractError
} from "../validation.mjs";
const root=new URL("../vectors/g1-candidate-20261207/",import.meta.url);
const raw=p=>readFileSync(new URL(p,root));
const read=p=>JSON.parse(raw(p));
const m=read("manifest.json"),binding=read("registry.json"),expected=read("expected.json"),v=read("vectors.json");
const base=JSON.parse(readFileSync(new URL("../vectors/canonical-vectors.json",import.meta.url)));
const encoder=new TextEncoder();
const bytes=x=>encoder.encode(JSON.stringify(x));
const code=c=>e=>e instanceof ContractError&&e.code===c;
const clone=structuredClone;
function at(x,p){for(const k of p)x=x[k];return x}
function mutate(x,ops){
  x=clone(x);
  for(const op of ops){
    if(op.op==="append"){at(x,op.path).push(clone(op.value));continue}
    if(op.op==="append_copy"){at(x,op.path).push(clone(at(x,op.from)));continue}
    const a=at(x,op.path.slice(0,-1)),k=op.path.at(-1);
    if(op.op==="remove"){if(Array.isArray(a))a.splice(k,1);else delete a[k]}
    else if(op.op==="set")a[k]=clone(op.value);
    else if(op.op==="repeat")a[k]=op.value.repeat(op.count);
    else throw Error("unknown fixture operation "+op.op);
  }return x;
}
for(const t of base.canonical_codec)test("original "+t.id,async()=>{
  const c=canonical(parseManifestBytes(encoder.encode(t.raw_json)));
  assert.equal(c,t.expected_canonical_utf8);
  assert.equal(await sha256(encoder.encode(c)),t.expected_sha256);
});
for(const t of base.negative_manifests)test("original "+t.id,()=>{
  const data=t.raw_hex===undefined?encoder.encode(t.raw_json):Buffer.from(t.raw_hex,"hex");
  assert.throws(()=>parseManifestBytes(data),code(t.expected.error_code));
});
for(const t of v.additional_raw)test("candidate "+t.id,()=>{
  const data=encoder.encode(t.raw_json??t.repeat.repeat(t.count));
  assert.throws(()=>parseManifestBytes(data),code(t.expected));
});
test("fixed candidate canonical bytes, digest, graph, recipes and source projection",async()=>{
  const c=await verifyBinding(raw("manifest.json"),binding);
  assert.equal(c.manifestSha256,expected.manifest_sha256);
  assert.equal(c.canonicalBytes.byteLength,expected.canonical_bytes);
  assert.deepEqual(Buffer.from(c.canonicalBytes),raw("manifest.canonical.json"));
  assert.deepEqual(c.order,expected.order);
  assert.deepEqual(binding.checks,expected.checks);
  await verifyRecipes(c);
  assert.equal(await moduleDigest(c),expected.base_module_sha256);
  assert.equal(await moduleDigest(c,[expected.edit]),expected.effective_module_sha256);
  assert.equal(await moduleDigest(c),expected.base_module_sha256);
});
test("every manifest set permutation retains identity",async()=>{
  const x=clone(m);
  for(const k of ["editable_files","files","modules","archives","packages","compile_units","test_targets"])x[k].reverse();
  x.artifact.chunks.reverse();
  for(const a of x.archives)a.imports.reverse();
  for(const p of x.packages)for(const k of ["go_files","test_files","xtest_files"])p[k].reverse();
  for(const u of x.compile_units){u.files.reverse();u.imports.reverse()}
  for(const t of x.test_targets)t.checks.reverse();
  const c=await verifyBinding(bytes(x),binding);
  assert.equal(c.manifestSha256,expected.manifest_sha256);
  assert.deepEqual(c.order,expected.order);
  await verifyRecipes(c);
});
for(const t of v.manifest_negative)test("candidate "+t.id+" "+t.expected,async()=>{
  const x=mutate(m,t.operations),b=mutate(binding,t.binding_operations??[]);
  await assert.rejects(async()=>{
    if(t.layer==="binding"){await verifyBinding(bytes(x),b);return}
    const c=await manifestCandidate(bytes(x));
    if(t.layer==="recipes")await verifyRecipes(c);
  },code(t.expected));
});
test("link identity conflict — two archives for same Go package",async()=>{
  // Test-only mutation: intentionally introduce a distinct ordinary app
  // archive in the external test, while testmain still imports its internal variant.
  // Repin only the affected importcfg descriptor to isolate the graph conflict.
  const x=clone(m),u=x.compile_units.find(u=>u.kind==="external_test");
  const dep=u.imports.find(a=>a.provider==="unit");
  dep.target="pkg:"+dep.import_path;
  // The path and digest below are independently fixed in the negative vector.
  const fix=read("link-conflict.json");
  assert.equal(fix.unit,u.id);
  assert.equal(fix.provider,dep.target);
  Object.assign(x.files.find(f=>f.path===u.importcfg),fix.recipe);
  const c=await manifestCandidate(bytes(x));
  await assert.rejects(()=>verifyRecipes(c),code("LINK_IDENTITY_CONFLICT"));
});
const req={contract_version:2,run_id:"r",experiment:binding.experiment,revision:binding.revision,timeout_ms:1000,edits:[]};
for(const t of v.request)test("candidate "+t.id+" "+t.expected,()=>{
  const x=mutate(req,t.operations),b=clone(binding);if(t.fixed)b.editable_files=[];
  if(t.expected==="PASS")assert.equal(validateRequest(x,[b],t.active??false),b);
  else assert.throws(()=>validateRequest(x,[b],t.active??false),code(t.expected));
});
test("edit order does not change effective digest",async()=>{
  const c=await verifyBinding(raw("manifest.json"),binding);
  const e=[expected.edit,{path:"src/app/extra.go",source:"package app\n"}];
  assert.equal(await moduleDigest(c,e),await moduleDigest(c,[...e].reverse()));
});
const envelope={contract_version:2,run_id:"r",experiment:binding.experiment,revision:binding.revision,message:"synthetic shape test"};
const failure={duration_ms:0,exit_code:null,toolchain_verified:false,compile_units:[],test_binaries:[],checks:[],cleanup:{guest_stop:"not_started",worker_terminate:"not_created"},output:"",output_truncated:false,resource_measurements:{guest_memory_budget_mib:768,cpus:1,output_bytes:0,peak_guest_memory_bytes:null}};
const errorMap=JSON.parse(readFileSync(new URL("../schema/error-map.json",import.meta.url)));
for(const [c,e] of Object.entries(errorMap.request))test("request mapping "+c,()=>{
  assert.deepEqual(errorFor(c),e);
  validateEventShape({...envelope,state:"failed",error:{reason:"request_error",error_code:c}});
});
for(const [c,e] of Object.entries(errorMap.terminal))test("terminal mapping "+c,()=>{
  assert.deepEqual(errorFor(c),e);
  const {state,...rest}=e;validateEventShape({...envelope,state,result:{...failure,...rest}});
});
test("unknown error code cannot resolve prototype properties",()=>{
  for(const x of ["toString","__proto__","constructor","UNKNOWN"])assert.throws(()=>errorFor(x),code("SCHEMA"));
});
test("queued and running have no result or error",()=>{
  for(const state of ["queued","running"]){
    validateEventShape({...envelope,state});
    assert.throws(()=>validateEventShape({...envelope,state,error:{reason:"request_error",error_code:"RUN_BUSY"}}),code("RESULT_INVALID"));
  }
});
const syntheticHash="1".repeat(64);
const {provenance_file,...source}=m.source;
const {compiler_file,linker_file,...toolchain}=m.toolchain;
// Shape-only fixture, never a real Guest acceptance result.
const success={...failure,reason:"accepted",exit_code:0,toolchain_verified:true,manifest_sha256:expected.manifest_sha256,module_path:m.module_path,source,toolchain,unkernel:m.unkernel,artifact_sha256:expected.artifact_sha256,base_module_sha256:expected.base_module_sha256,effective_module_sha256:expected.base_module_sha256,
 compile_units:binding.units.map(id=>({id,state:"compiled",exit_code:0,sha256:syntheticHash})),
 test_binaries:binding.targets.map(package_=>({package:package_,link_state:"linked",link_exit_code:0,test_state:"passed",test_exit_code:0,sha256:syntheticHash})),
 checks:binding.checks.map(name=>({name,state:"passed"})),
 cleanup:{guest_stop:"stopped",worker_terminate:"called"}};
test("synthetic succeeded shape is valid, not a proof of execution",()=>validateEventShape({...envelope,state:"succeeded",result:success}));
for(const [name,fn] of [
  ["missing manifest",r=>delete r.manifest_sha256],
  ["missing effective digest",r=>delete r.effective_module_sha256],
  ["missing compile hash",r=>delete r.compile_units[0].sha256],
  ["wrong compile exit",r=>r.compile_units[0].exit_code=1],
  ["missing linked hash",r=>delete r.test_binaries[0].sha256],
  ["test not run",r=>Object.assign(r.test_binaries[0],{test_state:"not_run",test_exit_code:null})],
  ["nonzero test",r=>r.test_binaries[0].test_exit_code=1],
  ["duplicate check",r=>r.checks.push(r.checks[0])],
  ["skipped check",r=>r.checks[0].state="skipped"],
  ["output truncated",r=>r.output_truncated=true],
  ["cleanup unconfirmed",r=>r.cleanup.guest_stop="unconfirmed"],
  ["failure code on success",r=>r.error_code="WORKER_LOST"],
  ["cause on success",r=>r.cause_reason="accepted"],
  ["missing checks",r=>r.checks=[]],
]){
 test("result rejects "+name,()=>{
   const r=clone(success);fn(r);
   assert.throws(()=>validateEventShape({...envelope,state:"succeeded",result:r}),code("RESULT_INVALID"));
 });
}
test("result rejects mismatched error mapping and both envelopes",()=>{
  assert.throws(()=>validateEventShape({...envelope,state:"timeout",result:{...failure,reason:"test_error",failure_phase:"test",error_code:"TEST_EXIT"}}),code("RESULT_INVALID"));
  assert.throws(()=>validateEventShape({...envelope,state:"failed",result:failure,error:{reason:"request_error",error_code:"RUN_BUSY"}}),e=>e instanceof ContractError);
});

test("verified candidate cannot be mutated or substituted",async()=>{
  const c=await verifyBinding(raw("manifest.json"),binding);
  assert.throws(()=>c.manifest.files[0].path="forged",TypeError);
  assert.throws(()=>c.order.reverse(),TypeError);
  const before=Buffer.from(c.canonicalBytes);
  c.canonicalBytes[0]=0;
  assert.deepEqual(Buffer.from(c.canonicalBytes),before);
  await verifyRecipes(c);
  await assert.rejects(()=>verifyRecipes({...c}),code("SCHEMA"));
  await assert.rejects(()=>moduleDigest({...c}),code("SCHEMA"));
});
test("module projection rejects over-budget and duplicate edits",async()=>{
  const c=await verifyBinding(raw("manifest.json"),binding);
  await assert.rejects(()=>moduleDigest(c,[expected.edit,expected.edit]),code("EDIT_DUPLICATE"));
  await assert.rejects(()=>moduleDigest(c,[{path:expected.edit.path,source:"中".repeat(21846)}]),code("EDIT_LIMIT"));
  await assert.rejects(()=>moduleDigest(c,[{path:"src/go.mod",source:""}]),code("EDIT_PATH"));
});
