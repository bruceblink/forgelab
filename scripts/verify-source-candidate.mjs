// Offline evidence check only; success is not a corresponding-source or license approval.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createReadStream} from "node:fs";
import {lstat,readFile,realpath} from "node:fs/promises";
import {resolve,relative,sep} from "node:path";
const root=await realpath(resolve(process.argv[2]??"."));
const m=JSON.parse(await readFile(new URL("../docs/audits/source-provenance-20261130.json",import.meta.url),"utf8"));
assert.equal(m.format,1);assert.equal(m.state,"PARTIAL_SOURCE_CANDIDATE_NOT_PUBLICATION_APPROVAL");
const seen=new Set();
for(const row of m.inputs){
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
console.log(JSON.stringify({status:"COLLECTED_INPUTS_VERIFIED_NOT_LICENSE_APPROVAL",files:seen.size,bytes:m.inputs.reduce((s,f)=>s+f.bytes,0)}));
