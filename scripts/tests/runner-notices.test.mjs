import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {loadProductSourceIndex} from "../product-source-index.mjs";
import {loadReviewedExperiments} from "../reviewed-experiments.mjs";
import {loadRunnerNotices,resolveRunnerNotices,verifyRunnerNotices} from "../reviewed-runner-notices.mjs";

const root=new URL("../../",import.meta.url);
const readJSON=async p=>JSON.parse(await readFile(new URL(p,root),"utf8"));
const document=await readJSON("experiments/runner-notices.json");
const declarations=await loadReviewedExperiments();
const lock=await readJSON("runner/platform-environment.lock.json");
const readRecord=name=>readJSON("docs/audits/"+name);
const readNotice=name=>readFile(new URL("docs/audits/"+name,root));
const resolve=(d=document,e=declarations,r=readRecord,n=readNotice)=>resolveRunnerNotices(d,e,lock,r,n);
const copy=()=>structuredClone(document);
const hex=c=>c.repeat(64);

test("existing five notice identities and public source index remain exact",async()=>{
  const plan=await loadRunnerNotices();
  assert(Object.isFrozen(plan)&&Object.isFrozen(plan.expected));
  assert.deepEqual(plan.expected,{
    "GO-LICENSE":"911f8f5782931320f5b8d1160a76365b83aea6447ee6c04fa6d5591467db9dad",
    "GO-PATENTS":"96f408bfae65bf137fc2525d3ecb030271c50c1e90799f87abf8846d8dd505cc",
    "SQLDB-LICENSE":"50439e24a761ce1d304c627bb9f17a1658b07f0f156ba3f8aeca67811fc933c7",
    "SYNC-LICENSE":"2d36597f7117c38b006835ae7f537487207d8ec407aa9d9980794b2030cbc067",
    "SYNC-PATENTS":"96f408bfae65bf137fc2525d3ecb030271c50c1e90799f87abf8846d8dd505cc"
  });
  verifyRunnerNotices(plan,Object.entries(plan.expected).map(([name,sha256])=>({path:"runner-notices/"+name,sha256})),
    await loadProductSourceIndex());
});
test("missing, extra, duplicate and substituted dependency notices fail closed",async()=>{
  for(const update of [
    d=>d.dependencies=[],
    d=>d.dependencies.push(structuredClone(d.dependencies[0])),
    d=>d.dependencies[0].sha256=hex("a"),
    d=>d.dependencies[0].version="v0.0.0",
    d=>d.dependencies[0].notices=[d.dependencies[0].notices[1]],
  ]){
    const d=copy();update(d);
    await assert.rejects(resolve(d),/reviewed runner notices:/);
  }
  const d=copy();
  d.go.sha256=hex("a");
  await assert.rejects(resolve(d),/Go distribution identity mismatch/);
});
test("unsafe paths, duplicate members and output collisions are rejected",async()=>{
  for(const update of [
    d=>d.go.notices[0].member="../LICENSE",
    d=>d.go.notices[0].name="../LICENSE",
    d=>d.dependencies[0].notices[0].name=d.go.notices[0].name,
    d=>d.dependencies[0].notices.push({...d.dependencies[0].notices[0],name:"EXTRA-LICENSE"}),
    d=>d.source_licenses[0].file="../license.txt",
    d=>d.source_licenses[0].record="../license.json",
  ]){
    const d=copy();update(d);await assert.rejects(resolve(d),/reviewed runner notices:/);
  }
});
test("separate external license evidence and exact source coverage are bound",async()=>{
  for(const update of [
    d=>d.source_licenses=[],
    d=>d.source_licenses[0].source_commits.shift(),
    d=>d.source_licenses[0].source_commits.push("a".repeat(40)),
    d=>d.source_licenses[0].license.commit="a".repeat(40),
    d=>d.source_licenses[0].license.included_separately_from_frozen_module_artifact=false
  ]){
    const d=copy();update(d);await assert.rejects(resolve(d),/reviewed runner notices:/);
  }
  await assert.rejects(resolve(document,declarations,readRecord,async()=>Buffer.from("changed")),
    /source license bytes or Git blob mismatch/);
});
test("a newly reviewed dependency needs notice coverage without verifier changes",async()=>{
  const dep={module_path:"example.com/new",version:"v1.0.0",sha256:hex("a")};
  const next=[...declarations,{source:{repository:"bruceblink/forgelab",commit:"a".repeat(40)},dependencies:[dep]}];
  await assert.rejects(resolve(document,next),/missing dependency notice archive/);
  const d=copy();
  d.dependencies.push({...dep,bytes:100,notices:[{name:"NEW-LICENSE",member:"LICENSE",sha256:hex("b")}]});
  const plan=await resolve(d,next);
  assert.equal(plan.expected["NEW-LICENSE"],hex("b"));
  assert(plan.required_index_lines.includes("/runner-notices/NEW-LICENSE"));
});
test("static verifier rejects missing, extra, tampered notices and missing exact links",async()=>{
  const plan=await loadRunnerNotices();
  const files=Object.entries(plan.expected).map(([name,sha256])=>({path:"runner-notices/"+name,sha256}));
  const index=plan.required_index_lines.join("\n");
  verifyRunnerNotices(plan,files,index);
  assert.throws(()=>verifyRunnerNotices(plan,files.slice(1),index),/unexpected runner notice set/);
  assert.throws(()=>verifyRunnerNotices(plan,[...files,{path:"runner-notices/extra",sha256:hex("f")}],index),/unexpected runner notice set/);
  assert.throws(()=>verifyRunnerNotices(plan,[{...files[0],sha256:hex("f")},...files.slice(1)],index),/runner notice digest mismatch/);
  assert.throws(()=>verifyRunnerNotices(plan,files,index.replace(plan.required_index_lines[0],plan.required_index_lines[0]+".wrong")),/missing source\/license index reference/);
});
