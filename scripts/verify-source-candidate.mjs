// Offline evidence check only; success is not a corresponding-source or license approval.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createReadStream} from "node:fs";
import {lstat,readFile,realpath} from "node:fs/promises";
import {resolve,relative,sep} from "node:path";
const [sourceRoot,release,...extra]=process.argv.slice(2);
assert(sourceRoot&&release&&!extra.length,"usage: node scripts/verify-source-candidate.mjs SOURCE_ROOT EXACT_UNKERNEL_TAG");
const root=await realpath(resolve(sourceRoot));
const audits=new URL("../docs/audits/",import.meta.url);
const registry=JSON.parse(await readFile(new URL("source-provenance-catalogs.json",audits),"utf8"));
assert.equal(registry.format,1);
assert(Object.hasOwn(registry.releases,release),"kernel not covered by audit");
const names=registry.releases[release];
assert(Array.isArray(names)&&names.length&&new Set(names).size===names.length,"invalid catalog registry");
const inputs=[];
for(const [i,name] of names.entries()){
  assert(typeof name==="string"&&/^[a-zA-Z0-9_+.-]+$/.test(name)&&name!=="."&&name!=="..","unsafe catalog name");
  const m=JSON.parse(await readFile(new URL(name,audits),"utf8"));
  assert.equal(m.format,1);assert.equal(m.state,"PARTIAL_SOURCE_CANDIDATE_NOT_PUBLICATION_APPROVAL");
  if(i===0){assert.equal(m.unkernel.tag,release);assert(!("base_catalog" in m),"invalid primary catalog");}
  else{assert.equal(m.base_catalog,names[0],"supplemental catalog not bound to primary");assert(!("unkernel" in m));}
  inputs.push(...m.inputs);
}
assert(inputs.length>0&&inputs.length<=10000,"invalid input count");
const seen=new Set();
for(const row of inputs){
  assert(typeof row.path==="string"&&row.path.split("/").every(p=>/^[a-zA-Z0-9_+.-]+$/.test(p)&&p!=="."&&p!==".."),"unsafe path");
  assert(!seen.has(row.path),"duplicate input");seen.add(row.path);
  const p=resolve(root,row.path),s=await lstat(p);
  assert(s.isFile()&&!s.isSymbolicLink(),"not regular file: "+row.path);
  const r=relative(root,await realpath(p));assert(r!==""&&!r.startsWith(".."+sep)&&r!=="..");
  assert.equal(s.size,row.bytes,"size mismatch: "+row.path);
  const sha=createHash("sha256"),expected=row.expected?createHash(row.algorithm):null;
  for await(const b of createReadStream(p)){sha.update(b);expected?.update(b);}
  assert.equal(sha.digest("hex"),row.sha256,"SHA-256 mismatch: "+row.path);
  if(expected)assert.equal(expected.digest("hex"),row.expected,"upstream digest mismatch: "+row.path);
}
console.log(JSON.stringify({status:"COLLECTED_INPUTS_VERIFIED_NOT_LICENSE_APPROVAL",files:seen.size,release,bytes:inputs.reduce((s,f)=>s+f.bytes,0)}));
