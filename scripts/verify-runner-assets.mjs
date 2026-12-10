// One compiled catalog and one byte verifier for product and offline packaging.
// No synthetic candidate, old protocol, fallback, or release authorization.
import {readFile,readdir,lstat} from "node:fs/promises";
import {resolve,join} from "node:path";
import {verifyBinding,verifyArtifact,sha256} from "../runner/contract/validation.mjs";
import entries from "../web/src/runtime/catalog.generated.mjs";

const check=(ok,detail)=>{if(!ok)throw Error(detail)};
const equal=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i]);
async function bytes(root,name,cap){
  const p=join(root,name),st=await lstat(p);
  check(st.isFile()&&st.size<=cap,"invalid runner asset: "+name);
  const data=await readFile(p);
  check(data.byteLength===st.size,"runner asset changed: "+name);
  return data;
}
export async function verifyRunnerAssets(dir){
  const root=resolve(dir);
  check(entries.length===1,"unexpected compiled catalog size");
  const {binding:b,editor}=entries[0];
  check(b.experiment==="go-errgroup-cancellation"&&b.revision==="v2","unexpected product revision");
  const base="runner-v2/"+b.manifest_sha256;
  const namespace=join(root,"runner-v2");
  check((await lstat(namespace)).isDirectory(),"runner namespace is not a directory");
  check(equal((await readdir(namespace)).sort(),[b.manifest_sha256]),"mixed runner candidate identities");
  check((await lstat(join(root,base))).isDirectory(),"runner candidate is not a directory");
  const manifest=await bytes(root,base+"/manifest.json",262144);
  const c=await verifyBinding(manifest,b);
  check(manifest.equals(Buffer.from(c.canonicalBytes)),"noncanonical runner Manifest");
  const m=c.manifest,chunks=[],names=[];
  for(const d of m.artifact.chunks){
    const name="part-"+String(d.index).padStart(2,"0")+".bin";
    chunks.push({index:d.index,data:await bytes(root,base+"/"+name,8388608)});
    names.push(name);
  }
  const v=await verifyArtifact(c,chunks);
  check(m.files.some(f=>f.path==="tool/editcheck"&&f.role==="tool"),"trusted edit checker missing");
  check(equal((await readdir(join(root,base))).sort(),["manifest.json","starter.go.txt","solution.go.txt",...names].sort()),
    "unexpected runner asset set");
  check(editor&&b.editable_files.length===1&&editor.path===b.editable_files[0],"invalid compiled editor binding");
  for(const name of ["starter","solution"]){
    const raw=await bytes(root,base+"/"+name+".go.txt",65536),d=editor[name];
    check(raw.byteLength===d.bytes&&await sha256(raw)===d.sha256,"editor digest mismatch: "+name);
    new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(raw);
    if(name==="starter")check(raw.equals(Buffer.from(v.readFile(editor.path))),"starter not the fixed source");
  }
  const {compiler_file,linker_file,...toolchain}=m.toolchain;
  return {
    contract_version:2,experiment:b.experiment,revision:b.revision,
    manifest_sha256:v.manifestSha256,artifact_sha256:v.artifactSha256,
    base_module_sha256:v.baseModuleSha256,module_path:m.module_path,
    toolchain,unkernel:{...m.unkernel},
    chunks:m.artifact.chunks.map((d,i)=>({path:base+"/"+names[i],bytes:d.bytes,sha256:d.sha256})),
    editor:{path:editor.path,starter:editor.starter,solution:editor.solution}
  };
}
