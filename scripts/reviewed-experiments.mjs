// Trusted build-time declarations, never fetched by the product Worker.
// Candidate and editor digests are resolved from committed admission evidence;
// a caller-supplied corpus or Registry cannot authorize a new experiment.
import {readFile,lstat} from "node:fs/promises";
import {createHash} from "node:crypto";
import {join} from "node:path";
import {fileURLToPath} from "node:url";

const root=fileURLToPath(new URL("../",import.meta.url));
const recordName=/^[a-z0-9][a-z0-9-]*\.json$/;
// Relative to the fixed audit directory, never a URL or user-selected root.
const inventoryName=/^(?:[a-z0-9][a-z0-9-]{0,127}\/){0,4}[a-z0-9][a-z0-9-]{0,127}\.json$/;
const maxEvidenceBytes=4194304;
const hashBytes=bytes=>createHash("sha256").update(bytes).digest("hex");
const slug=/^[a-z0-9][a-z0-9-]{0,127}$/;
const keyName=/^[a-z0-9][a-z0-9_-]{0,127}$/;
const oid=/^[a-f0-9]{40}$/;
const digest=/^[a-f0-9]{64}$/;
const repository=/^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const check=(ok,detail)=>{if(!ok)throw Error("reviewed experiment declarations: "+detail)};
const object=value=>value!==null&&typeof value==="object"&&!Array.isArray(value);
const exact=(value,keys)=>object(value)&&Object.keys(value).length===keys.length&&
  keys.every(key=>Object.hasOwn(value,key));
const match=(value,pattern)=>typeof value==="string"&&pattern.test(value);
const text=(value,cap)=>typeof value==="string"&&value.trim().length>0&&value.length<=cap&&
  !/[\u0000-\u001f\u007f]/.test(value);
const relativeFile=value=>typeof value==="string"&&value.length<=512&&
  value.split("/").every(part=>/^[A-Za-z0-9_.-]+$/.test(part)&&part!=="."&&part!=="..");
const frozen=value=>{
  if(object(value)||Array.isArray(value)){for(const child of Object.values(value))frozen(child);Object.freeze(value)}
  return value;
};
const own=(value,key)=>object(value)&&Object.hasOwn(value,key)?value[key]:undefined;

// Exposed for pure schema/evidence regression tests; production callers use
// the fixed-path loader below, not a configurable reader or selection file.
export async function resolveReviewedExperiments(document,readRecord,readInventory){
  check(exact(document,["schema_version","entries"])&&document.schema_version===4&&
    Array.isArray(document.entries)&&document.entries.length>0,"invalid registry envelope");
  const entries=structuredClone(document.entries),ids=new Set(),identities=new Set(),manifests=new Set(),solutions=new Set();
  const records=new Map(),resolved=[],dependencyIdentities=new Map();
  async function getRecord(name){
    check(match(name,recordName),"invalid evidence filename");
    if(!records.has(name)){
      const value=await readRecord(name);
      check(object(value),"invalid evidence record");
      records.set(name,value);
    }
    return records.get(name);
  }
  for(const e of entries){
    check(exact(e,["id","experiment","revision","source","editable_files","candidate","reference_edit","title","description","source_inventory","materialization","dependencies"]),"invalid entry fields");
    check(match(e.id,slug)&&match(e.experiment,slug)&&match(e.revision,slug),"invalid experiment identity");
    const identity=JSON.stringify([e.experiment,e.revision]);
    check(!ids.has(e.id)&&!identities.has(identity),"duplicate experiment identity");
    ids.add(e.id);identities.add(identity);
    check(exact(e.source,["repository","stage_tag","commit","tree"])&&
      match(e.source.repository,repository)&&(e.source.stage_tag===""||match(e.source.stage_tag,slug))&&
      match(e.source.commit,oid)&&match(e.source.tree,oid),"invalid source identity");
    check(text(e.title,160)&&text(e.description,1024),"invalid presentation");
    check(Array.isArray(e.editable_files)&&e.editable_files.length<=1&&e.editable_files.every(relativeFile),"invalid editable files");
    check(exact(e.candidate,["record","keys"])&&match(e.candidate.record,recordName)&&
      Array.isArray(e.candidate.keys)&&e.candidate.keys.length>0&&e.candidate.keys.length<=4&&
      e.candidate.keys.every(key=>match(key,keyName)),"invalid candidate evidence reference");
    const inventory=e.source_inventory;
    check(exact(inventory,["record","sha256"])&&match(inventory.record,inventoryName)&&
      inventory.record.length<=512&&match(inventory.sha256,digest),"invalid source inventory reference");
    const mat=e.materialization;
    check(object(mat)&&["repo-module","historical-errgroup","database-checkout"].includes(mat.kind),
      "invalid source materialization");
    if(mat.kind==="repo-module"){
      check(exact(mat,["kind","module_root"])&&relativeFile(mat.module_root)&&
        (mat.module_root.startsWith("experiments/")||mat.module_root.startsWith("runner/contract/fixtures/"))&&
        e.source.repository==="bruceblink/forgelab"&&e.source.stage_tag===""&&!e.editable_files.length,
        "invalid local module materialization");
    }else if(mat.kind==="historical-errgroup"){
      check(exact(mat,["kind","origin_root"])&&relativeFile(mat.origin_root)&&
        mat.origin_root.startsWith("experiments/")&&e.source.repository==="bruceblink/forgelab"&&
        e.source.stage_tag===""&&e.editable_files.length===1,"invalid historical errgroup materialization");
    }else{
      check(exact(mat,["kind"])&&e.source.repository==="bruceblink/go-sqldb"&&
        e.source.stage_tag!==""&&!e.editable_files.length,"invalid database materialization");
    }
    check(Array.isArray(e.dependencies)&&e.dependencies.length<=32,"invalid dependency declarations");
    const dependencyKeys=new Set();
    for(const dep of e.dependencies){
      check(exact(dep,["module_path","version","sha256"])&&
        typeof dep.module_path==="string"&&dep.module_path.length<=512&&
        dep.module_path.split("/").every(p=>/^[a-z0-9][a-z0-9._-]*$/.test(p)&&!p.endsWith("."))&&
        typeof dep.version==="string"&&dep.version.length<=128&&
        /^v[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/.test(dep.version)&&
        match(dep.sha256,digest),"invalid reviewed dependency");
      const key=JSON.stringify([dep.module_path,dep.version]);
      check(!dependencyKeys.has(key),"duplicate reviewed dependency");
      dependencyKeys.add(key);
      check(!dependencyIdentities.has(key)||dependencyIdentities.get(key)===dep.sha256,
        "conflicting reviewed dependency identity");
      dependencyIdentities.set(key,dep.sha256);
    }
    check(mat.kind!=="database-checkout"||e.dependencies.length===0,"database dependencies are not admitted");
    const record=await getRecord(e.candidate.record);
    const candidate=e.candidate.keys.reduce(own,record);
    check(object(candidate)&&candidate.status==="G1_BYTES_VERIFIED"&&
      ["manifest_sha256","artifact_sha256","base_module_sha256"].every(key=>match(own(candidate,key),digest)),
      "invalid admitted candidate evidence");
    if(e.source.stage_tag!==""){
      const source=own(record,"source");
      check(object(source)&&source.repository===e.source.repository&&source.tag===e.source.stage_tag&&
        source.commit===e.source.commit&&source.tree===e.source.tree,"source evidence identity mismatch");
    }
    const bytes=await readInventory(inventory.record);
    check(bytes instanceof Uint8Array&&bytes.byteLength>0&&bytes.byteLength<=maxEvidenceBytes&&
      hashBytes(bytes)===inventory.sha256,"source inventory digest mismatch");
    const input=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
    check(object(input),"invalid source inventory");
    if(e.source.stage_tag!==""){
      check(input.repository===e.source.repository&&input.tag===e.source.stage_tag&&
        input.commit===e.source.commit&&input.tree===e.source.tree,"source inventory identity mismatch");
    }
    check(!manifests.has(candidate.manifest_sha256),"duplicate Manifest digest");
    manifests.add(candidate.manifest_sha256);
    let referenceEdit=null;
    if(e.editable_files.length){
      const ref=e.reference_edit;
      check(exact(ref,["record","file"])&&match(ref.record,recordName)&&
        typeof ref.file==="string"&&/^[a-z0-9][a-z0-9.-]*\.go\.txt$/.test(ref.file)&&
        !solutions.has(ref.file),"invalid reference edit file");
      solutions.add(ref.file);
      const edit=own(await getRecord(ref.record),"reference_edit");
      check(object(edit)&&edit.path===e.editable_files[0]&&Number.isSafeInteger(edit.bytes)&&
        edit.bytes>0&&edit.bytes<=65536&&match(edit.sha256,digest),"invalid reference edit evidence");
      referenceEdit={path:edit.path,bytes:edit.bytes,sha256:edit.sha256};
    }else check(e.reference_edit===null,"fixed experiment must not declare a reference edit");
    resolved.push({...e,expected:{
      manifest_sha256:candidate.manifest_sha256,artifact_sha256:candidate.artifact_sha256,
      base_module_sha256:candidate.base_module_sha256
    },referenceEdit});
  }
  return frozen(resolved);
}

async function readBytes(path,cap){
  const st=await lstat(path);
  check(st.isFile()&&st.size>0&&st.size<=cap,"invalid declaration/evidence file");
  const bytes=await readFile(path);
  check(bytes.byteLength===st.size,"declaration/evidence file changed");
  return bytes;
}
async function readJSON(path,cap){
  return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(await readBytes(path,cap)));
}
// Exported for filesystem regression tests; production uses the fixed root.
export async function readSourceInventory(auditRoot,name){
  check(match(name,inventoryName)&&name.length<=512,"invalid source inventory reference");
  let dir=auditRoot;
  check((await lstat(dir)).isDirectory(),"invalid source inventory directory");
  const parts=name.split("/");
  for(const part of parts.slice(0,-1)){
    dir=join(dir,part);
    check((await lstat(dir)).isDirectory(),"invalid source inventory directory");
  }
  return readBytes(join(dir,parts.at(-1)),maxEvidenceBytes);
}
export async function loadReviewedExperiments(){
  const document=await readJSON(join(root,"experiments/product-registry.json"),262144);
  const auditRoot=join(root,"docs/audits");
  check((await lstat(join(root,"docs"))).isDirectory(),"invalid source inventory directory");
  return resolveReviewedExperiments(document,name=>readJSON(join(auditRoot,name),maxEvidenceBytes),
    name=>readSourceInventory(auditRoot,name));
}
