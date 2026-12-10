// Stage the one reviewed v2 product candidate for the upcoming atomic
// product cutover. Build-time only; never downloads or publishes assets.
import {readFile,lstat,readdir,mkdir,mkdtemp,writeFile,rename,rm,realpath}
  from "node:fs/promises";
import {resolve,join,dirname,relative,isAbsolute} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import {verifyBinding,verifyArtifact,sha256} from "../runner/contract/validation.mjs";

const repo=fileURLToPath(new URL("../",import.meta.url));
const fixed=JSON.parse(await readFile(join(repo,"docs/audits/g4-runtime-core-20261210.json"))).candidates["errgroup-v2"];
const origin=JSON.parse(await readFile(join(repo,"docs/audits/g2-errgroup-input-20261209.json")));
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

export async function stageRunnerAssets(corpus,destination){
  const root=await directory(resolve(corpus)),candidate=await directory(join(root,"errgroup-v2"));
  check(inside(root,candidate),"candidate directory escapes corpus");
  const parent=await realpath(dirname(resolve(destination))),dest=join(parent,resolve(destination).split("/").at(-1));
  check(!inside(await realpath(repo),dest)&&!inside(root,dest),"staging must remain outside source and corpus");
  await absent(dest);
  const manifest=await regular(candidate,"manifest.json",262144);
  const registry=await regular(candidate,"registry.json",262144);
  // The G4 audited candidate digest is committed independently of this
  // directory. A self-authored verification.json is never the trust root.
  check(await sha256(manifest)===fixed.manifest_sha256,"unreviewed Manifest");
  const binding=JSON.parse(registry);
  check(binding.manifest_sha256===fixed.manifest_sha256,"unreviewed Registry binding");
  const c=await verifyBinding(manifest,binding);
  check(manifest.equals(Buffer.from(c.canonicalBytes)),"noncanonical product Manifest");
  const m=c.manifest;
  check(m.experiment==="go-errgroup-cancellation"&&m.revision==="v2"&&
    m.source.repository==="bruceblink/forgelab"&&m.source.commit==="4ebf1c065a986751ecbefa97037c34cd150b8613"&&
    m.source.tree==="e4ecb701ac504098db4baefb304f2ca0a37871b9"&&
    exact(m.editable_files,["src/taskgroup/run.go"]),"unexpected reviewed product identity");
  check(m.files.some(f=>f.path==="tool/editcheck"&&f.role==="tool"),"missing trusted edit checker");
  const names=m.artifact.chunks.map(d=>"part-"+String(d.index).padStart(2,"0")+".bin");
  check(exact((await readdir(candidate)).sort(),["manifest.json","registry.json","verification.json",...names].sort()),
    "unexpected candidate file set");
  const chunks=[];
  for(const [index,name] of names.entries()){
    const raw=await regular(candidate,name,8388608);
    chunks.push({index,data:raw});
  }
  const verified=await verifyArtifact(c,chunks);
  check(verified.artifactSha256===fixed.artifact_sha256&&
    verified.baseModuleSha256===fixed.base_module_sha256,"reviewed candidate identity changed");
  const path=m.editable_files[0],starter=verified.readFile(path),
        solution=await regular(root,"solution-edit.go.txt",65536);
  check(starter.byteLength<=65536,"starter editor budget");
  textCheck(starter);textCheck(solution);
  const starterInfo=await descriptor(starter),solutionInfo=await descriptor(solution);
  check(origin.reference_edit.path===path&&origin.reference_edit.bytes===solutionInfo.bytes&&
    origin.reference_edit.sha256===solutionInfo.sha256,"reference solution bytes differ");
  const catalog=[{binding,editor:{path,starter:starterInfo,solution:solutionInfo}}];
  const tmp=await mkdtemp(join(parent,".forgelab-runner-assets-"));
  try{
    const staged=join(tmp,"stage"),publicRoot=join(staged,"public","runner-v2",fixed.manifest_sha256);
    await mkdir(publicRoot,{recursive:true,mode:0o700});
    await writeFile(join(publicRoot,"manifest.json"),manifest,{flag:"wx"});
    for(const [i,name] of names.entries())await writeFile(join(publicRoot,name),chunks[i].data,{flag:"wx"});
    await writeFile(join(publicRoot,"starter.go.txt"),starter,{flag:"wx"});
    await writeFile(join(publicRoot,"solution.go.txt"),solution,{flag:"wx"});
    // Exactly one build-generated authority; the network does not provide a
    // second Registry. The UI cutover will import this module at build time.
    await writeFile(join(staged,"catalog.generated.mjs"),
      "// Generated from the reviewed v2 candidate; do not edit.\nexport default "+JSON.stringify(catalog)+";\n",{flag:"wx"});
    await absent(dest);await rename(staged,dest);
  }finally{await rm(tmp,{recursive:true,force:true})}
  return {status:"PRIVATE_PRODUCT_ASSET_STAGE_VERIFIED",experiment:m.experiment,revision:m.revision,
    manifest_sha256:fixed.manifest_sha256,artifact_sha256:verified.artifactSha256,
    base_module_sha256:verified.baseModuleSha256,public_files:1+names.length+2,
    chunk_count:names.length,editor:{path,starter:starterInfo,solution:solutionInfo},
    active_product_migration:"NOT_DONE",registration:"NOT_RUN",publication:"NOT_AUTHORIZED"};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{
    check(process.argv.length===4,"usage: node scripts/stage-runner-assets.mjs CORPUS DESTINATION");
    console.log(JSON.stringify(await stageRunnerAssets(process.argv[2],process.argv[3])));
  }catch(e){console.error("RUNNER ASSET STAGE BLOCKED:",e.message);process.exitCode=1}
}
