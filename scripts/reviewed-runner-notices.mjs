// Trusted build-time distribution declarations, not a legal compliance decision.
// Both the installer and the static verifier resolve this same closed plan.
import {readFile,lstat} from "node:fs/promises";
import {createHash} from "node:crypto";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {loadReviewedExperiments} from "./reviewed-experiments.mjs";

const root=fileURLToPath(new URL("../",import.meta.url));
const check=(ok,detail)=>{if(!ok)throw Error("reviewed runner notices: "+detail)};
const object=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const exact=(v,keys)=>object(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const match=(v,re)=>typeof v==="string"&&re.test(v);
const sha=/^[a-f0-9]{64}$/,oid=/^[a-f0-9]{40}$/;
const noticeName=/^[A-Z0-9][A-Z0-9._-]{0,127}$/;
const recordName=/^[a-z0-9][a-z0-9-]*\.json$/,textName=/^[a-z0-9][a-z0-9-]*\.txt$/;
const relativeFile=v=>typeof v==="string"&&v.length<=512&&v.split("/").every(p=>/^[A-Za-z0-9._-]+$/.test(p)&&p!=="."&&p!=="..");
const licenseMember=v=>/^(?:licen[cs]e|copying)(?:[._-].*)?$/i.test(v.split("/").at(-1));
const hash=(algorithm,bytes)=>createHash(algorithm).update(bytes).digest("hex");
const depKey=d=>JSON.stringify([d.module_path,d.version]);
const srcKey=(repository,commit)=>JSON.stringify([repository,commit]);
const positive=(n,max)=>Number.isSafeInteger(n)&&n>0&&n<=max;
const sameSet=(a,b)=>a.size===b.size&&[...a].every(x=>b.has(x));
const freeze=v=>{
  if(object(v)||Array.isArray(v)){for(const x of Object.values(v))freeze(x);Object.freeze(v)}
  return v;
};

// Injectable readers are only for independent schema/closure tests. The
// production loader fixes every input root to the reviewed repository.
export async function resolveRunnerNotices(document,declarations,lock,readRecord,readNotice){
  check(exact(document,["schema_version","go","dependencies","source_licenses"])&&document.schema_version===1,
    "invalid notice declaration");
  const d=structuredClone(document), expected=new Map(), links=new Set();
  const add=(name,digest)=>{
    check(match(name,noticeName)&&match(digest,sha),"invalid notice identity");
    check(!expected.has(name),"duplicate output notice");
    expected.set(name,digest);links.add("/runner-notices/"+name);
  };
  const archiveNotices=rows=>{
    check(Array.isArray(rows)&&rows.length>0&&rows.length<=64,"invalid archive notices");
    const members=new Set();
    for(const row of rows){
      check(exact(row,["name","member","sha256"])&&relativeFile(row.member),"invalid notice member");
      check(!members.has(row.member),"duplicate notice member");
      members.add(row.member);add(row.name,row.sha256);
    }
    check([...members].some(licenseMember),"archive license notice missing");
  };
  check(exact(d.go,["version","sha256","bytes","notices"])&&d.go.version===lock.runtime.go_version&&
    d.go.sha256===lock.runtime.go_distribution_sha256&&match(d.go.sha256,sha)&&positive(d.go.bytes,128*1024**2),
    "Go distribution identity mismatch");
  archiveNotices(d.go.notices);

  const requiredDeps=new Map();
  for(const e of declarations)for(const dep of e.dependencies){
    const k=depKey(dep);
    check(!requiredDeps.has(k)||requiredDeps.get(k)===dep.sha256,"conflicting dependency identity");
    requiredDeps.set(k,dep.sha256);
  }
  check(Array.isArray(d.dependencies)&&d.dependencies.length<=1024,"invalid dependency notices");
  const coveredDeps=new Set();
  for(const dep of d.dependencies){
    check(exact(dep,["module_path","version","sha256","bytes","notices"])&&positive(dep.bytes,32*1024**2),
      "invalid dependency notice archive");
    const k=depKey(dep);
    check(requiredDeps.has(k)&&requiredDeps.get(k)===dep.sha256&&!coveredDeps.has(k),
      "unreviewed, duplicate or mismatched dependency notice archive");
    coveredDeps.add(k);archiveNotices(dep.notices);
  }
  check(sameSet(coveredDeps,new Set(requiredDeps.keys())),"missing dependency notice archive");

  // Local ForgeLab sources are not represented as external license grants.
  // Every selected external source identity must be covered explicitly.
  const requiredSources=new Set(declarations.filter(e=>e.source.repository!=="bruceblink/forgelab")
    .map(e=>srcKey(e.source.repository,e.source.commit)));
  check(Array.isArray(d.source_licenses)&&d.source_licenses.length<=1024,"invalid source license declarations");
  const coveredSources=new Set();
  for(const item of d.source_licenses){
    check(exact(item,["repository","source_commits","record","file","license"])&&
      Array.isArray(item.source_commits)&&item.source_commits.length>0&&
      match(item.record,recordName)&&match(item.file,textName),"invalid source license declaration");
    for(const commit of item.source_commits){
      const k=srcKey(item.repository,commit);
      check(match(commit,oid)&&requiredSources.has(k)&&!coveredSources.has(k),"unreviewed or duplicate source license coverage");
      coveredSources.add(k);links.add("https://github.com/"+item.repository+"/commit/"+commit);
    }
    const l=item.license;
    check(exact(l,["repository","path","commit","parent_commit","git_blob","bytes","sha256",
      "notice_file","included_separately_from_frozen_module_artifact"])&&
      l.repository===item.repository&&relativeFile(l.path)&&licenseMember(l.path)&&match(l.commit,oid)&&
      match(l.parent_commit,oid)&&item.source_commits.includes(l.parent_commit)&&match(l.git_blob,oid)&&
      positive(l.bytes,65536)&&l.included_separately_from_frozen_module_artifact===true,"invalid separate source license identity");
    add(l.notice_file,l.sha256);
    const record=await readRecord(item.record);
    check(exact(record?.license,Object.keys(l))&&Object.keys(l).every(k=>record.license[k]===l[k]),
      "source license evidence mismatch");
    const raw=await readNotice(item.file);
    check(raw instanceof Uint8Array&&raw.byteLength===l.bytes&&hash("sha256",raw)===l.sha256&&
      hash("sha1",Buffer.concat([Buffer.from("blob "+l.bytes+"\0","ascii"),raw]))===l.git_blob,
      "source license bytes or Git blob mismatch");
    links.add("https://github.com/"+item.repository+"/commit/"+l.commit);
  }
  check(sameSet(coveredSources,requiredSources),"missing source license coverage");
  return freeze({...d,expected:Object.fromEntries([...expected].sort(([a],[b])=>a<b?-1:a>b?1:0)),
    required_index_lines:[...links].sort()});
}

async function readBytes(path,cap){
  const st=await lstat(path);
  check(st.isFile()&&positive(st.size,cap),"invalid declaration or evidence file");
  const bytes=await readFile(path);
  check(bytes.byteLength===st.size,"declaration or evidence changed");
  return bytes;
}
async function readJSON(path,cap){
  return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(await readBytes(path,cap)));
}
export async function loadRunnerNotices(){
  const audits=join(root,"docs/audits");
  for(const dir of [join(root,"docs"),audits,join(root,"experiments"),join(root,"runner")])
    check((await lstat(dir)).isDirectory(),"invalid declaration or evidence directory");
  const [document,declarations,lock]=await Promise.all([
    readJSON(join(root,"experiments/runner-notices.json"),262144),loadReviewedExperiments(),
    readJSON(join(root,"runner/platform-environment.lock.json"),262144)]);
  return resolveRunnerNotices(document,declarations,lock,
    name=>readJSON(join(audits,name),4194304),name=>readBytes(join(audits,name),65536));
}

// Require the exact public notice namespace and reviewed original bytes.
export function verifyRunnerNotices(plan,files,index){
  const actual=files.filter(f=>f.path.startsWith("runner-notices/"));
  const expected=Object.entries(plan.expected);
  check(actual.length===expected.length&&actual.every(f=>Object.hasOwn(plan.expected,f.path.slice("runner-notices/".length))),
    "unexpected runner notice set");
  const names=new Map(actual.map(f=>[f.path.slice("runner-notices/".length),f.sha256]));
  for(const [name,digest] of expected)check(names.get(name)===digest,"runner notice digest mismatch: "+name);
  const lines=new Set(index.split(/\r?\n/));
  for(const line of plan.required_index_lines)check(lines.has(line),"missing source/license index reference: "+line);
}
