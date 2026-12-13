// Stage reviewed v2 candidates using one build-time verifier and one catalog.
// The product CLI selects exactly the reviewed G5.4 experiment set.
// Explicit reviewed subsets are used only by build-time tests;
// no runtime or network input can select its entries.
import {readFile,lstat,readdir,mkdir,mkdtemp,writeFile,rename,rm,realpath}
  from "node:fs/promises";
import {resolve,join,dirname,relative,isAbsolute} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import {verifyBinding,verifyArtifact,sha256} from "../runner/contract/validation.mjs";

const repo=fileURLToPath(new URL("../",import.meta.url));
const stage01Record=JSON.parse(await readFile(join(repo,"docs/audits/g5-stage01-admission-20261212.json")));
const stage05Record=JSON.parse(await readFile(join(repo,"docs/audits/g5-stage05-admission-20261212.json")));
const fixed={...JSON.parse(await readFile(join(repo,"docs/audits/g4-runtime-core-20261210.json"))).candidates,
  "stage01":stage01Record.candidate,"stage05":stage05Record.candidate};
const origin=JSON.parse(await readFile(join(repo,"docs/audits/g2-errgroup-input-20261209.json")));
const reviewed={
  "errgroup-v2":{
    experiment:"go-errgroup-cancellation",revision:"v2",
    commit:"4ebf1c065a986751ecbefa97037c34cd150b8613",tree:"e4ecb701ac504098db4baefb304f2ca0a37871b9",
    editable:["src/taskgroup/run.go"]
  },
  "real-module":{
    experiment:"g3-real-module-reference",revision:"candidate-20261209",
    commit:"8e884177deadbfc4fc0ff318f198b6e8a5bfe105",tree:"3e2534fb07a0de18c5ff25869a173d70da80cfbd",
    editable:[]
  },
  "stage01":{
    experiment:"go-sqldb-stage01",revision:"candidate-20261209",
    repository:stage01Record.source.repository,stage_tag:stage01Record.source.tag,
    commit:stage01Record.source.commit,tree:stage01Record.source.tree,editable:[]
  },
  "stage05":{
    experiment:"go-sqldb-stage05",revision:"candidate-20261209",
    repository:stage05Record.source.repository,stage_tag:stage05Record.source.tag,
    commit:stage05Record.source.commit,tree:stage05Record.source.tree,editable:[]
  }
};
const check=(ok,detail)=>{if(!ok)throw Error(detail)};
const exact=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const inside=(root,path)=>{
  const rel=relative(root,path);
  return rel===""||(!isAbsolute(rel)&&rel!==".."&&!rel.startsWith("../"));
};
async function regular(root,path,cap){
  const file=join(root,path),st=await lstat(file);
  check(st.isFile()&&st.size<=cap,"invalid candidate file: "+path);
  const data=await readFile(file);
  check(data.length===st.size,"candidate file changed: "+path);
  return data;
}
async function absent(path){
  try{await lstat(path);throw Error("output already exists: "+path)}
  catch(e){if(e.code!=="ENOENT")throw e}
}
async function directory(path){
  check((await lstat(path)).isDirectory(),"not a regular directory");
  return realpath(path);
}
const descriptor=async b=>({bytes:b.byteLength,sha256:await sha256(b)});
const textCheck=b=>new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(b);

async function prepare(root,id){
  const spec=reviewed[id],expected=fixed[id];
  const candidate=await directory(join(root,id));
  check(inside(root,candidate),"candidate directory escapes corpus");
  const manifest=await regular(candidate,"manifest.json",262144);
  const registry=await regular(candidate,"registry.json",262144);
  // Audited identities are committed independently of this directory.
  // Candidate-supplied verification.json never authorizes anything.
  check(await sha256(manifest)===expected.manifest_sha256,"unreviewed Manifest");
  const binding=JSON.parse(registry);
  check(binding.manifest_sha256===expected.manifest_sha256,"unreviewed Registry binding");
  const c=await verifyBinding(manifest,binding);
  check(manifest.equals(Buffer.from(c.canonicalBytes)),"noncanonical product Manifest");
  const m=c.manifest;
  check(m.experiment===spec.experiment&&m.revision===spec.revision&&
    m.source.repository===(spec.repository??"bruceblink/forgelab")&&m.source.commit===spec.commit&&
    m.source.tree===spec.tree&&exact(m.editable_files,spec.editable)&&
    (spec.stage_tag===undefined||m.source.stage_tag===spec.stage_tag),"unexpected reviewed product identity");
  const names=m.artifact.chunks.map(d=>"part-"+String(d.index).padStart(2,"0")+".bin");
  check(exact((await readdir(candidate)).sort(),["manifest.json","registry.json","verification.json",...names].sort()),
    "unexpected candidate file set");
  const chunks=[];
  for(const [index,name] of names.entries()){
    const raw=await regular(candidate,name,8388608);
    chunks.push({index,data:raw});
  }
  const verified=await verifyArtifact(c,chunks);
  check(verified.artifactSha256===expected.artifact_sha256&&
    verified.baseModuleSha256===expected.base_module_sha256,"reviewed candidate identity changed");
  let editor=null,starter,solution;
  if(spec.editable.length){
    check(spec.editable.length===1&&m.files.some(f=>f.path==="tool/editcheck"&&f.role==="tool"),
      "missing trusted edit checker");
    const path=spec.editable[0];
    starter=verified.readFile(path);
    solution=await regular(root,"solution-edit.go.txt",65536);
    check(starter.byteLength<=65536,"starter editor budget");
    textCheck(starter);textCheck(solution);
    const starterInfo=await descriptor(starter),solutionInfo=await descriptor(solution);
    check(origin.reference_edit.path===path&&origin.reference_edit.bytes===solutionInfo.bytes&&
      origin.reference_edit.sha256===solutionInfo.sha256,"reference solution bytes differ");
    editor={path,starter:starterInfo,solution:solutionInfo};
  }
  const entry={binding,editor};
  const summary={experiment:m.experiment,revision:m.revision,
    manifest_sha256:expected.manifest_sha256,artifact_sha256:verified.artifactSha256,
    base_module_sha256:verified.baseModuleSha256,public_files:1+names.length+(editor?2:0),
    chunk_count:names.length,editor};
  return {entry,summary,manifest,names,chunks,starter,solution};
}

/** Build-time selection of audited candidates only; not a product registration API. */
export async function stageReviewedAssetSet(corpus,destination,selection){
  check(Array.isArray(selection)&&selection.length>0&&
    new Set(selection).size===selection.length&&selection.every(id=>typeof id==="string"&&Object.hasOwn(reviewed,id)),
    "invalid reviewed candidate selection");
  // Stable ordering keeps the default errgroup entry first; caller ordering
  // cannot change the generated authority or its byte identity.
  const ids=Object.keys(reviewed).filter(id=>selection.includes(id));
  const root=await directory(resolve(corpus));
  const parent=await realpath(dirname(resolve(destination))),dest=join(parent,resolve(destination).split("/").at(-1));
  check(!inside(await realpath(repo),dest)&&!inside(root,dest),"staging must remain outside source and corpus");
  await absent(dest);
  const candidates=[];
  for(const id of ids)candidates.push(await prepare(root,id));
  const entries=candidates.map(c=>c.entry);
  check(new Set(entries.map(e=>e.binding.manifest_sha256)).size===entries.length&&
    new Set(entries.map(e=>JSON.stringify([e.binding.experiment,e.binding.revision]))).size===entries.length,
    "duplicate reviewed identity");
  const tmp=await mkdtemp(join(parent,".forgelab-runner-assets-"));
  try{
    const staged=join(tmp,"stage");
    for(const c of candidates){
      const publicRoot=join(staged,"public","runner-v2",c.entry.binding.manifest_sha256);
      await mkdir(publicRoot,{recursive:true,mode:0o700});
      await writeFile(join(publicRoot,"manifest.json"),c.manifest,{flag:"wx"});
      for(const [i,name] of c.names.entries())await writeFile(join(publicRoot,name),c.chunks[i].data,{flag:"wx"});
      if(c.entry.editor){
        await writeFile(join(publicRoot,"starter.go.txt"),c.starter,{flag:"wx"});
        await writeFile(join(publicRoot,"solution.go.txt"),c.solution,{flag:"wx"});
      }
    }
    // One generated authority for the complete selected set.
    await writeFile(join(staged,"catalog.generated.mjs"),
      "// Generated from the reviewed v2 candidate; do not edit.\nexport default "+JSON.stringify(entries)+";\n",{flag:"wx"});
    await absent(dest);await rename(staged,dest);
  }finally{await rm(tmp,{recursive:true,force:true})}
  return {status:"PRIVATE_REVIEWED_ASSET_SET_VERIFIED",candidates:candidates.map(c=>c.summary),
    registration:"NOT_RUN",publication:"NOT_AUTHORIZED"};
}

// This is the sole product registration selection. Host and Worker import
// the same generated catalog, whose exact bytes the installer checks.
export async function stageRunnerAssets(corpus,destination){
  const staged=await stageReviewedAssetSet(corpus,destination,["errgroup-v2","real-module","stage01","stage05"]);
  return {...staged,status:"PRODUCT_ASSET_SET_STAGE_VERIFIED",registration:"COMPILED_CANDIDATE"};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{
    check(process.argv.length===4,"usage: node scripts/stage-runner-assets.mjs CORPUS DESTINATION");
    console.log(JSON.stringify(await stageRunnerAssets(process.argv[2],process.argv[3])));
  }catch(e){console.error("RUNNER ASSET STAGE BLOCKED:",e.message);process.exitCode=1}
}
