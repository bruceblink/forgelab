// Shared data-only replay used unchanged in Node and in real Chromium.
import corpus from "../vectors/g1-artifact-20261208.json" with {type:"json"};
import cancellationVector from "../vectors/g1-cancellation-20261208.json" with {type:"json"};
import baseManifest from "../vectors/g1-candidate-20261207/manifest.json" with {type:"json"};
import baseBinding from "../vectors/g1-candidate-20261207/registry.json" with {type:"json"};
import baseBundle from "../vectors/g1-candidate-20261207/bundle.json" with {type:"json"};
import {ContractError,manifestCandidate,verifyBinding,verifyArtifact,sha256} from "../validation.mjs";
export const artifactCases=corpus.cases;
const ensure=(ok,label)=>{if(!ok)throw Error(label)};
const decode=s=>Uint8Array.from(atob(s),ch=>ch.charCodeAt(0));
const encode=o=>new TextEncoder().encode(JSON.stringify(o));

export function artifactFixture(v){
  const m=structuredClone(baseManifest),binding=structuredClone(baseBinding);
  m.artifact=structuredClone(v.artifact);
  const replacements=new Map((v.replace_files??[]).map(f=>[f.path,f]));
  m.files=m.files.map(f=>structuredClone(replacements.get(f.path)??f));
  m.files.push(...structuredClone(v.extra_files??[]));
  m.files.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  binding.manifest_sha256=v.manifest_sha256;
  const chunks=(v.bundle==="base"?baseBundle.chunks:v.chunks_base64).map((b,index)=>({index,data:decode(b)}));
  switch(v.mode){
    case "normal": break;
    case "reverse": chunks.reverse();break;
    case "missing": chunks.pop();break;
    case "extra": chunks.push({index:chunks.length,data:new Uint8Array([0])});break;
    case "duplicate": chunks[1].index=0;break;
    case "index": chunks[1].index=chunks.length;break;
    case "short": chunks[0].data=chunks[0].data.subarray(0,-1);break;
    case "tamper": chunks[0].data[0]^=1;break;
    case "unavailable": chunks[0].data=null;break;
    default: throw Error("unknown fixed fixture mode "+v.mode);
  }
  return {m,binding,chunks};
}
export async function runArtifactCase(v){
  const {m,binding,chunks}=artifactFixture(v);
  // Bind the independently pinned Manifest before exercising the deeper
  // layer. No negative may pass merely by failing outer Manifest admission.
  const c=await verifyBinding(encode(m),binding);
  ensure(c.manifestSha256===v.manifest_sha256,v.id+" binding");
  let actual;
  try{
    actual=await verifyArtifact(c,chunks);
  }catch(e){
    ensure(e instanceof ContractError&&e.code===v.expected,
      v.id+" "+v.name+": expected "+v.expected+", got "+(e.code??e.name)+" "+e.message);
    return {id:v.id,outcome:e.code};
  }
  ensure(v.expected==="PASS",v.id+" "+v.name+": unexpectedly accepted");
  ensure(actual.manifestSha256===v.manifest_sha256,v.id+" manifest identity");
  ensure(actual.artifactSha256===v.artifact.sha256,v.id+" artifact identity");
  ensure(actual.baseModuleSha256===v.base_module_sha256,v.id+" base identity");
  ensure(actual.expandedBytes===v.expanded_bytes&&actual.tarBytes===v.tar_bytes,v.id+" byte accounting");
  ensure(JSON.stringify(actual.files.map(f=>f.path))===JSON.stringify(m.files.map(f=>f.path)),v.id+" file set");
  for(const f of m.files){
    const b=actual.readFile(f.path);
    ensure(b.byteLength===f.bytes&&await sha256(b)===f.sha256,v.id+" "+f.path);
    // No alias from a returned file buffer into the verified store.
    if(b.byteLength){b[0]^=1;ensure(await sha256(actual.readFile(f.path))===f.sha256,v.id+" copy isolation")}
  }
  return {id:v.id,outcome:"PASS",files:actual.files.length,expandedBytes:actual.expandedBytes,tarBytes:actual.tarBytes};
}
export async function artifactBoundaryChecks(){
  const v=artifactCases[0],{m,binding,chunks}=artifactFixture(v),raw=encode(m);
  const unbound=await manifestCandidate(raw);
  let rejected=false;
  try{await verifyArtifact(unbound,chunks)}catch(e){rejected=e instanceof ContractError&&e.code==="MANIFEST_DIGEST"}
  ensure(rejected,"unbound Manifest accepted");
  const c=await verifyBinding(raw,binding);
  rejected=false;
  try{await verifyArtifact({...c},chunks)}catch(e){rejected=e instanceof ContractError&&e.code==="MANIFEST_DIGEST"}
  ensure(rejected,"substituted candidate accepted");
  const promise=verifyArtifact(c,chunks);
  // Input snapshots must not retain caller-owned byte aliases across awaits.
  for(const ch of chunks)ch.data.fill(0);
  const a=await promise;
  ensure(a.artifactSha256===v.artifact.sha256,"mutation during hashing");
  rejected=false;
  try{a.readFile("src/../outside")}catch(e){rejected=e instanceof ContractError&&e.code==="FILE_MISSING"}
  ensure(rejected,"undeclared file exposed");
  ensure(Object.isFrozen(a)&&Object.isFrozen(a.files)&&Object.isFrozen(a.files[0]),"mutable artifact metadata");
  return {id:"BOUNDARY",outcome:"PASS"};
}

// Review regression: repeated early TAR rejection, broken gzip and a
// subsequent valid artifact in the same process/browser. The caller waits
// for the entire pipeline to settle; no late pull or detached rejection may
// leak into the next attempt. Keep the original fixed vectors unchanged.
export async function artifactCancellationChecks(){
  const negative=artifactCases.filter(v=>["A14","A17","A18","A56","A57"].includes(v.id));
  ensure(negative.length===5,"fixed cancellation vectors");
  let rejected=0;
  for(let round=0;round<12;round++){
    const outcomes=await Promise.all(negative.map(runArtifactCase));
    ensure(outcomes.every(r=>r.outcome!=="PASS"),"negative pipeline result");
    rejected+=outcomes.length;
  }
  // A pinned multi-slice source: append fixed zero bytes to the original
  // negative gzip. Both the outer Manifest and compressed identities were
  // computed independently; do not regenerate expected values in JS.
  const v=cancellationVector,original=artifactCases.find(x=>x.id===v.source_case);
  const f=artifactFixture(original),raw=new Uint8Array(v.artifact.bytes);
  let at=0;
  for(const ch of f.chunks){raw.set(ch.data,at);at+=ch.data.byteLength}
  ensure(raw.byteLength-at===v.zero_tail_bytes,"fixed cancellation tail");
  f.m.artifact=structuredClone(v.artifact);
  f.binding.manifest_sha256=v.manifest_sha256;
  const c=await verifyBinding(encode(f.m),f.binding);
  let offset=0;
  const chunks=v.artifact.chunks.map(d=>{const data=raw.subarray(offset,offset+d.bytes);offset+=d.bytes;return {index:d.index,data}});
  ensure(offset===raw.byteLength&&raw.byteLength>4096,"multiple compressed input slices");
  for(let round=0;round<8;round++){
    let observed=false;
    try{await verifyArtifact(c,chunks)}catch(e){observed=e instanceof ContractError&&e.code===v.expected}
    ensure(observed,"multi-slice cancellation result");
    rejected++;
  }
  const positive=await runArtifactCase(artifactCases[0]);
  ensure(positive.outcome==="PASS","successful run after cancellations");
  return {id:"CANCELLATION",outcome:"PASS",rejected};
}
