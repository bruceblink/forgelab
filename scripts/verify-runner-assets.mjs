// Verify staged assets against one trusted build-generated catalog.
// The single-entry product wrapper is retained until the atomic G5.2
// offline/UI cutover; it cannot admit a second production identity yet.
import {readFile,readdir,lstat} from "node:fs/promises";
import {resolve,join} from "node:path";
import {verifyBinding,verifyArtifact,sha256} from "../runner/contract/validation.mjs";
import entries from "../web/src/runtime/catalog.generated.mjs";

const check=(ok,detail)=>{if(!ok)throw Error(detail)};
const equal=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i]);
const hex=/^[a-f0-9]{64}$/;
async function bytes(root,name,cap){
  const p=join(root,name),st=await lstat(p);
  check(st.isFile()&&st.size<=cap,"invalid runner asset: "+name);
  const data=await readFile(p);
  check(data.byteLength===st.size,"runner asset changed: "+name);
  return data;
}
async function verifyEntry(root,{binding:b,editor}){
  const base="runner-v2/"+b.manifest_sha256;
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
  const editorNames=[];
  if(m.editable_files.length===0){
    check(editor===null,"fixed runner must not expose editor assets");
  }else{
    check(m.files.some(f=>f.path==="tool/editcheck"&&f.role==="tool"),"trusted edit checker missing");
    check(editor&&b.editable_files.length===1&&editor.path===b.editable_files[0],"invalid compiled editor binding");
    for(const name of ["starter","solution"]){
      const filename=name+".go.txt";
      const raw=await bytes(root,base+"/"+filename,65536),d=editor[name];
      check(d&&raw.byteLength===d.bytes&&await sha256(raw)===d.sha256,"editor digest mismatch: "+name);
      new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(raw);
      if(name==="starter")check(raw.equals(Buffer.from(v.readFile(editor.path))),"starter not the fixed source");
      editorNames.push(filename);
    }
  }
  check(equal((await readdir(join(root,base))).sort(),["manifest.json",...editorNames,...names].sort()),
    "unexpected runner asset set");
  const {compiler_file,linker_file,...toolchain}=m.toolchain;
  return {
    contract_version:2,experiment:b.experiment,revision:b.revision,
    manifest_sha256:v.manifestSha256,artifact_sha256:v.artifactSha256,
    base_module_sha256:v.baseModuleSha256,module_path:m.module_path,
    toolchain,unkernel:{...m.unkernel},
    chunks:m.artifact.chunks.map((d,i)=>({path:base+"/"+names[i],bytes:d.bytes,sha256:d.sha256})),
    editor:editor===null?null:{path:editor.path,starter:editor.starter,solution:editor.solution}
  };
}

/** Trusted build-time catalog only; directory contents cannot add authority. */
export async function verifyRunnerAssetSet(dir,catalog){
  check(Array.isArray(catalog)&&catalog.length>0,"invalid compiled catalog");
  const snapshot=structuredClone(catalog),identities=new Set(),digests=new Set();
  for(const e of snapshot){
    const b=e?.binding;
    check(e&&Object.keys(e).length===2&&Object.hasOwn(e,"binding")&&Object.hasOwn(e,"editor")&&
      b&&typeof b.experiment==="string"&&b.experiment.length>0&&
      typeof b.revision==="string"&&b.revision.length>0&&
      typeof b.manifest_sha256==="string"&&hex.test(b.manifest_sha256),"invalid compiled runner identity");
    const id=JSON.stringify([b.experiment,b.revision]);
    check(!identities.has(id)&&!digests.has(b.manifest_sha256),"duplicate compiled runner identity");
    identities.add(id);digests.add(b.manifest_sha256);
  }
  const root=resolve(dir),namespace=join(root,"runner-v2");
  check((await lstat(namespace)).isDirectory(),"runner namespace is not a directory");
  check(equal((await readdir(namespace)).sort(),[...digests].sort()),"mixed runner candidate identities");
  const verified=[];
  for(const e of snapshot)verified.push(await verifyEntry(root,e));
  return verified;
}

export async function verifyRunnerAssets(dir){
  check(entries.length===1,"unexpected compiled catalog size");
  const {binding:b}=entries[0];
  check(b.experiment==="go-errgroup-cancellation"&&b.revision==="v2","unexpected product revision");
  return (await verifyRunnerAssetSet(dir,entries))[0];
}
