import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {loadReviewedExperiments} from "../reviewed-experiments.mjs";
import {loadRunnerNotices} from "../reviewed-runner-notices.mjs";
import {loadProductSourceIndex,loadProductSourcePlan,renderProductSourceIndex,verifyProductSourceIndex,
  verifyIndexedCatalog,verifyIndexedRunners} from "../product-source-index.mjs";
import compiled from "../../web/src/runtime/catalog.generated.mjs";

const root=new URL("../../",import.meta.url);
const json=async path=>JSON.parse(await readFile(new URL(path,root),"utf8"));
const declarations=await loadReviewedExperiments();
const notices=await loadRunnerNotices();
const lock=await json("runner/platform-environment.lock.json");
const provenance=await json("docs/audits/source-provenance-unkernel-v0.3.0-261129-61519ce-20261201.json");
const render=(d=declarations,n=notices,l=lock,p=provenance)=>renderProductSourceIndex(d,n,l,p);

test("exact deterministic public index covers all five reviewed source and artifact identities",async()=>{
  const plan=await loadProductSourcePlan(),text=plan.text;
  assert.equal(text,render());
  assert.equal(await loadProductSourceIndex(),text);
  const cli=execFileSync(process.execPath,[fileURLToPath(new URL("../product-source-index.mjs",import.meta.url))]);
  assert.deepEqual(cli,Buffer.from(text,"utf8"));
  assert.equal(declarations.length,5);
  const lines=new Set(text.split("\n"));
  for(const e of declarations){
    assert(lines.has("Source commit: "+e.source.commit));
    assert(lines.has("Source tree: "+e.source.tree));
    assert(lines.has("Manifest SHA-256: "+e.expected.manifest_sha256));
    assert(lines.has("Artifact SHA-256: "+e.expected.artifact_sha256));
    assert(lines.has("Base module SHA-256: "+e.expected.base_module_sha256));
    const path=e.materialization.module_root??e.materialization.origin_root??"";
    assert(lines.has("https://github.com/"+e.source.repository+"/tree/"+e.source.commit+(path?"/"+path:"")));
  }
  for(const line of notices.required_index_lines)assert(lines.has(line));
  assert(lines.has("https://proxy.golang.org/golang.org/x/sync/@v/v0.7.0.zip"));
  assert.match(text,/NOT a determination that the complete/);
  assert.match(text,/separate license\/source-distribution review/);
});

test("pure rendering supports a newly declared local module without a special branch",()=>{
  const d=structuredClone(declarations[1]);
  d.id="independent-fixture";d.experiment="independent-fixture";d.revision="v1";
  d.source.commit="a".repeat(40);d.source.tree="b".repeat(40);
  d.materialization.module_root="experiments/independent-fixture";
  d.expected.manifest_sha256="c".repeat(64);
  const text=render([...declarations,d]);
  assert(text.includes("https://github.com/bruceblink/forgelab/tree/"+d.source.commit+"/"+d.materialization.module_root));
  assert(text.includes("Manifest SHA-256: "+d.expected.manifest_sha256));
  // A pure test-only source index is not sufficient to register a candidate.
  assert.throws(()=>verifyIndexedCatalog([...declarations,d],compiled),/catalog set mismatch/);
});
test("invalid source, duplicate identities and dependency closure fail closed",()=>{
  for(const mutate of [
    d=>d.push(structuredClone(d[0])),
    d=>d[1].materialization.module_root="../outside",
    d=>d[0].materialization.origin_root="experiments/../outside",
    d=>d[0].source.commit="main",
    d=>d[0].source.repository="x/../z",
    d=>d[0].dependencies=[]
  ]){
    const d=structuredClone(declarations);mutate(d);
    assert.throws(()=>render(d),/product source index:/);
  }
  const p=structuredClone(provenance);p.unkernel.commit="main";
  assert.throws(()=>render(declarations,notices,lock,p),/Unkernel source evidence mismatch/);
  const n=structuredClone(notices);n.go.sha256="a".repeat(64);
  assert.throws(()=>render(declarations,n),/Go distribution evidence mismatch/);
});
test("index content must match exactly; omissions, additions and altered digests are rejected",async()=>{
  const text=await loadProductSourceIndex();
  verifyProductSourceIndex(Buffer.from(text),text);
  for(const bad of [text.trimEnd(),text+"extra\n",text.replace(declarations[1].source.commit,"0".repeat(40)),
    text.replace(declarations[1].expected.artifact_sha256,"0".repeat(64))]){
    assert.throws(()=>verifyProductSourceIndex(Buffer.from(bad),text),/generated source index differs/);
  }
});
test("index binds exact compiled catalog and verified runner identities",()=>{
  verifyIndexedCatalog(declarations,compiled);
  const altered=structuredClone(compiled);
  altered[0].binding.source.tree="a".repeat(40);
  assert.throws(()=>verifyIndexedCatalog(declarations,altered),/catalog identity mismatch/);
  assert.throws(()=>verifyIndexedCatalog(declarations,[...compiled].reverse()),/catalog identity mismatch/);
  const runners=declarations.map(e=>({experiment:e.experiment,revision:e.revision,...e.expected}));
  verifyIndexedRunners(declarations,runners);
  assert.throws(()=>verifyIndexedRunners(declarations,runners.slice(1)),/runner set mismatch/);
  const bad=structuredClone(runners);bad[0].artifact_sha256="0".repeat(64);
  assert.throws(()=>verifyIndexedRunners(declarations,bad),/runner identity mismatch/);
});
