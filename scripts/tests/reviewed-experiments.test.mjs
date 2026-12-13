import {test} from "node:test";
import assert from "node:assert/strict";
import {loadReviewedExperiments,resolveReviewedExperiments} from "../reviewed-experiments.mjs";
import compiled from "../../web/src/runtime/catalog.generated.mjs";

const hex=c=>c.repeat(64),oid=c=>c.repeat(40);
const entry=(id="fixed-a")=>({
  id,experiment:id,revision:"v1",source:{repository:"example/repo",stage_tag:"",commit:oid("a"),tree:oid("b")},
  editable_files:[],candidate:{record:id+".json",keys:["candidate"]},reference_edit:null,
  title:"Fixed experiment",description:"Run verified tests."
});
const evidence=d=>({candidate:{status:"G1_BYTES_VERIFIED",manifest_sha256:hex(d),artifact_sha256:hex("b"),base_module_sha256:hex("c")}});
const doc=(...entries)=>({schema_version:1,entries});
const reader=async name=>evidence(name==="fixed-a.json"?"a":"d");

test("current declarations preserve exact ordered compiled identity and editor scope",async()=>{
  const resolved=await loadReviewedExperiments();
  assert.equal(resolved.length,compiled.length);
  for(const [i,e] of resolved.entries()){
    const {binding:b,editor}=compiled[i];
    assert.equal(e.experiment,b.experiment);assert.equal(e.revision,b.revision);
    assert.equal(e.expected.manifest_sha256,b.manifest_sha256);
    assert.deepEqual(e.editable_files,b.editable_files);
    assert.deepEqual(e.source,Object.fromEntries(Object.keys(e.source).map(key=>[key,b.source[key]])));
    assert.equal(e.referenceEdit?.path??null,editor?.path??null);
    if(editor)assert.deepEqual(e.referenceEdit,{path:editor.path,...editor.solution});
  }
  assert(Object.isFrozen(resolved)&&Object.isFrozen(resolved[0].source));
});
test("new fixed declarations use the same resolver without adding code branches",async()=>{
  const a=entry(),b=entry("fixed-b");
  const out=await resolveReviewedExperiments(doc(b,a),reader);
  assert.deepEqual(out.map(e=>e.id),["fixed-b","fixed-a"]);
  assert.deepEqual(out.map(e=>e.expected.manifest_sha256),[hex("d"),hex("a")]);
});
test("invalid envelope, unknown fields, duplicate identity and digest fail closed",async()=>{
  const a=entry(),b=entry("fixed-b");
  for(const d of [{schema_version:2,entries:[a]},doc(),doc({...a,unreviewed:true}),doc(a,a),
    doc(a,{...b,experiment:a.experiment}),doc(a,{...b,candidate:a.candidate})]){
    await assert.rejects(resolveReviewedExperiments(d,reader),/reviewed experiment declarations:/);
  }
});
test("unsafe evidence references and invalid source or candidate do not authorize staging",async()=>{
  const a=entry();
  let reads=0;
  for(const d of [
    doc({...a,id:"../fixed-a"}),
    doc({...a,candidate:{record:"../fixed-a.json",keys:["candidate"]}}),
    doc({...a,candidate:{record:"fixed-a.json",keys:["__proto__","candidate"]}}),
    doc({...a,source:{...a.source,commit:"main"}}),
    doc({...a,editable_files:["../escape"]}),
    doc({...a,title:"\n"})
  ])await assert.rejects(resolveReviewedExperiments(d,async name=>{reads++;return reader(name)}),/reviewed experiment declarations:/);
  assert.equal(reads,0);
  await assert.rejects(resolveReviewedExperiments(doc(a),async()=>({candidate:{...evidence("a").candidate,status:"NOT_RUN"}})),/invalid admitted candidate evidence/);
  await assert.rejects(resolveReviewedExperiments(doc({...a,source:{...a.source,stage_tag:"stage-a"}}),reader),/source evidence identity mismatch/);
});
test("fixed entries reject editor evidence; editable entries require exact reference bytes identity",async()=>{
  const a=entry(),ref={record:"fixed-a.json",file:"solution-a.go.txt"};
  await assert.rejects(resolveReviewedExperiments(doc({...a,reference_edit:ref}),reader),/fixed experiment/);
  const edit={path:"src/a.go",bytes:123,sha256:hex("f")};
  const value={...a,editable_files:[edit.path],reference_edit:ref};
  const read=async()=>({...evidence("a"),reference_edit:edit});
  const [ok]=await resolveReviewedExperiments(doc(value),read);
  assert.deepEqual(ok.referenceEdit,edit);
  await assert.rejects(resolveReviewedExperiments(doc({...value,editable_files:["src/b.go"]}),read),/invalid reference edit evidence/);
  await assert.rejects(resolveReviewedExperiments(doc({...value,reference_edit:{...ref,file:"../solution-a.go.txt"}}),read),/invalid reference edit file/);
});
