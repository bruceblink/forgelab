import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdtemp,mkdir,writeFile,symlink,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {loadReviewedExperiments,resolveReviewedExperiments as resolveRaw,readSourceInventory} from "../reviewed-experiments.mjs";
import compiled from "../../web/src/runtime/catalog.generated.mjs";

const hex=c=>c.repeat(64),oid=c=>c.repeat(40);
const inventoryBytes=Buffer.from('{"files":[]}\n');
const inventoryDigest=createHash("sha256").update(inventoryBytes).digest("hex");
const inventoryReader=async()=>inventoryBytes;
const resolveReviewedExperiments=(document,readRecord,readInventory=inventoryReader)=>
  resolveRaw(document,readRecord,readInventory);
const entry=(id="fixed-a")=>({
  id,experiment:id,revision:"v1",source:{repository:"bruceblink/forgelab",stage_tag:"",commit:oid("a"),tree:oid("b")},
  materialization:{kind:"repo-module",module_root:"experiments/fixed-module"},dependencies:[],
  editable_files:[],source_inventory:{record:"reviewed/inventory.json",sha256:inventoryDigest},candidate:{record:id+".json",keys:["candidate"]},reference_edit:null,
  title:"Fixed experiment",description:"Run verified tests."
});
const evidence=d=>({candidate:{status:"G1_BYTES_VERIFIED",manifest_sha256:hex(d),artifact_sha256:hex("b"),base_module_sha256:hex("c")}});
const doc=(...entries)=>({schema_version:4,entries});
const reader=async name=>evidence(name==="fixed-a.json"?"a":"d");

test("current declarations preserve exact ordered compiled identity and editor scope",async()=>{
  const resolved=await loadReviewedExperiments();
  assert.equal(resolved.length,compiled.length);
  for(const [i,e] of resolved.entries()){
    const {binding:b,editor}=compiled[i];
    assert.equal(e.experiment,b.experiment);assert.equal(e.revision,b.revision);
    assert.equal(e.expected.manifest_sha256,b.manifest_sha256);
    assert.match(e.source_inventory.sha256,/^[a-f0-9]{64}$/);
    assert(Object.isFrozen(e.source_inventory));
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
  for(const d of [{schema_version:3,entries:[a]},doc(),doc({...a,unreviewed:true}),doc(a,a),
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
  await assert.rejects(resolveReviewedExperiments(doc({...a,materialization:{kind:"database-checkout"},source:{...a.source,repository:"bruceblink/go-sqldb",stage_tag:"stage-a"}}),reader),/source evidence identity mismatch/);
});
test("fixed entries reject editor evidence; editable entries require exact reference bytes identity",async()=>{
  const a=entry(),ref={record:"fixed-a.json",file:"solution-a.go.txt"};
  await assert.rejects(resolveReviewedExperiments(doc({...a,reference_edit:ref}),reader),/fixed experiment/);
  const edit={path:"src/a.go",bytes:123,sha256:hex("f")};
  const value={...a,materialization:{kind:"historical-errgroup",origin_root:"experiments/legacy"},editable_files:[edit.path],reference_edit:ref};
  const read=async()=>({...evidence("a"),reference_edit:edit});
  const [ok]=await resolveReviewedExperiments(doc(value),read);
  assert.deepEqual(ok.referenceEdit,edit);
  await assert.rejects(resolveReviewedExperiments(doc({...value,editable_files:["src/b.go"]}),read),/invalid reference edit evidence/);
  await assert.rejects(resolveReviewedExperiments(doc({...value,reference_edit:{...ref,file:"../solution-a.go.txt"}}),read),/invalid reference edit file/);
});

test("inventory references reject traversal and malformed digest before reads",async()=>{
  const a=entry();
  let reads=0;
  for(const inventory of [
    {record:"../inventory.json",sha256:inventoryDigest},
    {record:"reviewed/../inventory.json",sha256:inventoryDigest},
    {record:"/inventory.json",sha256:inventoryDigest},
    {record:"reviewed\\inventory.json",sha256:inventoryDigest},
    {record:"reviewed/inventory.json",sha256:"wrong"},
    {...a.source_inventory,unreviewed:true}
  ])await assert.rejects(resolveReviewedExperiments(doc({...a,source_inventory:inventory}),reader,
      async()=>{reads++;return inventoryBytes}),/invalid source inventory reference/);
  assert.equal(reads,0);
});
test("inventory binds exact bytes and tagged source identity",async()=>{
  const a=entry();
  await assert.rejects(resolveReviewedExperiments(doc(a),reader,async()=>Buffer.from('{"files":[]}')),/source inventory digest mismatch/);
  const tagged={...a,materialization:{kind:"database-checkout"},source:{...a.source,repository:"bruceblink/go-sqldb",stage_tag:"stage-a"}};
  const candidate=async()=>({...evidence("a"),source:{repository:tagged.source.repository,
    tag:tagged.source.stage_tag,commit:tagged.source.commit,tree:tagged.source.tree}});
  await assert.rejects(resolveReviewedExperiments(doc(tagged),candidate),/source inventory identity mismatch/);
  const bytes=Buffer.from(JSON.stringify({repository:tagged.source.repository,tag:tagged.source.stage_tag,
    commit:tagged.source.commit,tree:tagged.source.tree}));
  tagged.source_inventory={...a.source_inventory,sha256:createHash("sha256").update(bytes).digest("hex")};
  const [resolved]=await resolveReviewedExperiments(doc(tagged),candidate,async()=>bytes);
  assert.equal(resolved.source_inventory.sha256,tagged.source_inventory.sha256);
});
test("inventory loader rejects symlinked directory and file",async()=>{
  const root=await mkdtemp(join(tmpdir(),"forgelab-inventory-test-"));
  try{
    await mkdir(join(root,"real"));
    await writeFile(join(root,"real","record.json"),inventoryBytes);
    await symlink(join(root,"real"),join(root,"alias"),"dir");
    await symlink(join(root,"real","record.json"),join(root,"link.json"));
    assert.deepEqual(await readSourceInventory(root,"real/record.json"),inventoryBytes);
    await assert.rejects(readSourceInventory(root,"alias/record.json"),/invalid source inventory directory/);
    await assert.rejects(readSourceInventory(root,"link.json"),/invalid declaration\/evidence file/);
  }finally{await rm(root,{recursive:true,force:true})}
});

test("materialization is a restricted type and path, not executable input",async()=>{
  const a=entry();
  for(const materialization of [{kind:"command",command:"go run x"},{kind:"repo-module",module_root:"experiments/../x"},
    {kind:"repo-module",module_root:"scripts"},{kind:"database-checkout"}])
    await assert.rejects(resolveReviewedExperiments(doc({...a,materialization}),reader),/materialization/);
  const [b]=await resolveReviewedExperiments(doc({...a,materialization:{kind:"repo-module",module_root:"experiments/new-module"}}),reader);
  assert.equal(b.materialization.module_root,"experiments/new-module");
});
test("dependency declarations reject missing fields, duplicates and conflicting identities",async()=>{
  const a=entry(),b=entry("fixed-b"),dep={module_path:"example.com/lib",version:"v1.2.3",sha256:hex("d")};
  for(const dependencies of [[{...dep,version:"main"}],[{...dep,module_path:"example.com/../lib"}],
    [{...dep,sha256:"bad"}],[dep,dep],[{...dep,url:"https://example.com/lib.zip"}]])
    await assert.rejects(resolveReviewedExperiments(doc({...a,dependencies}),reader),/reviewed dependency/);
  await assert.rejects(resolveReviewedExperiments(doc({...a,dependencies:[dep]},
    {...b,dependencies:[{...dep,sha256:hex("e")}]}),reader),/conflicting reviewed dependency identity/);
  const entries=await resolveReviewedExperiments(doc({...a,dependencies:[dep]},{...b,dependencies:[dep]}),reader);
  assert.deepEqual(entries.map(e=>e.dependencies),[[dep],[dep]]);
});
