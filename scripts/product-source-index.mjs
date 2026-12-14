// Deterministic source/provenance index for the reviewed product set.
// No network, runtime registration, or legal distribution approval.
import {readFile,lstat} from "node:fs/promises";
import {fileURLToPath,pathToFileURL} from "node:url";
import {resolve,join} from "node:path";
import {loadReviewedExperiments} from "./reviewed-experiments.mjs";
import {loadRunnerNotices} from "./reviewed-runner-notices.mjs";
import compiled from "../web/src/runtime/catalog.generated.mjs";

const root=fileURLToPath(new URL("../",import.meta.url));
const check=(ok,message)=>{if(!ok)throw Error("product source index: "+message)};
const sha=/^[a-f0-9]{64}$/,oid=/^[a-f0-9]{40}$/;
const order=(a,b)=>a<b?-1:a>b?1:0;
const relativePath=p=>typeof p==="string"&&p.length<=512&&p.split("/").every(x=>/^[A-Za-z0-9._-]+$/.test(x)&&x!=="."&&x!=="..");
const repoName=/^[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const slug=/^[a-z0-9][a-z0-9-]{0,127}$/;
const releaseName=/^v[0-9][A-Za-z0-9.-]{0,127}$/;
const depKey=d=>JSON.stringify([d.module_path,d.version,d.sha256]);
const sortedNotices=rows=>[...rows].sort((a,b)=>order(a.name,b.name));
const sourceUrl=(repository,commit,path="")=>"https://github.com/"+repository+"/tree/"+commit+(path?"/"+path:"");

// Production inputs are resolved by the existing reviewed declaration and
// notice resolvers. This pure renderer is also used by focused tests.
export function renderProductSourceIndex(declarations,notices,lock,provenance){
  const runtime=lock.runtime,u=provenance.unkernel;
  check(runtime.engine==="unkernel"&&releaseName.test(u.tag)&&oid.test(u.commit)&&
    u.tag===runtime.unkernel_release&&u.package_sha256===runtime.unkernel_distribution_sha256&&
    u.kernel_sha256===runtime.kernel_sha256&&sha.test(u.package_sha256)&&sha.test(u.kernel_sha256),
    "Unkernel source evidence mismatch");
  check(notices.go.version===runtime.go_version&&notices.go.sha256===runtime.go_distribution_sha256,
    "Go distribution evidence mismatch");
  check(Array.isArray(declarations)&&declarations.length>0,"empty product set");
  const dependencyKeys=new Set(notices.dependencies.map(depKey));
  const declaredDeps=new Set(declarations.flatMap(e=>e.dependencies.map(depKey)));
  check(dependencyKeys.size===declaredDeps.size&&[...declaredDeps].every(k=>dependencyKeys.has(k)),
    "dependency source index coverage mismatch");
  const lines=[
    "ForgeLab third-party source and license index",
    "",
    "Generated from reviewed product and distribution declarations.",
    "This index is a provenance aid, NOT a determination that the complete",
    "corresponding-source distribution obligations have been met. A public",
    "deployment must pass the separate license/source-distribution review",
    "described in docs/cloudflare.md.",
    "",
    "Unkernel reference runtime (unmodified SDK and embedded Linux kernel/base system):",
    "Release: "+u.tag,
    "Package SHA-256: "+u.package_sha256,
    "Kernel SHA-256: "+u.kernel_sha256,
    "Upstream release:",
    "https://github.com/pithings/unkernel/releases/tag/"+u.tag,
    "Pinned upstream source (including build scripts, Linux patches and guest tools):",
    sourceUrl("pithings/unkernel",u.commit),
    "Upstream third-party notices:",
    "https://github.com/pithings/unkernel/blob/"+u.commit+"/THIRD-PARTY.md",
    "Kernel sources and build instructions:",
    "https://github.com/pithings/unkernel/blob/"+u.commit+"/kernel/README.md",
    "BusyBox package/source pins:",
    "https://github.com/pithings/unkernel/blob/"+u.commit+"/guest/base/pins.sh",
    "",
    "Distributed upstream notices (same origin):",
    "/vendor/unkernel/LICENSE",
    "/vendor/unkernel/LICENSE-MIT",
    "/vendor/unkernel/THIRD-PARTY.md",
    "",
    "Reviewed product experiments (ordered by product declaration):"
  ];
  const seen=new Set();
  for(const e of declarations){
    const s=e.source,m=e.materialization;
    check(slug.test(e.id)&&slug.test(e.experiment)&&slug.test(e.revision)&&repoName.test(s.repository)&&
      oid.test(s.commit)&&oid.test(s.tree)&&!seen.has(e.id)&&
      (s.stage_tag===""||slug.test(s.stage_tag))&&sha.test(e.source_inventory.sha256)&&
      sha.test(e.expected.manifest_sha256)&&sha.test(e.expected.artifact_sha256)&&sha.test(e.expected.base_module_sha256),
      "invalid or duplicate product source identity");
    seen.add(e.id);
    let path="";
    if(m.kind==="repo-module"){
      check(relativePath(m.module_root),"invalid module source path");
      path=m.module_root;
    }else if(m.kind==="historical-errgroup"){
      // This is the retained fixed historical transformation adapter, not a
      // new module selection rule. New modules use their declared module_root.
      check(relativePath(m.origin_root),"invalid historical source path");
      path=m.origin_root;
    }else check(m.kind==="database-checkout","unsupported materialization");
    lines.push("",e.id+" — "+e.experiment+" / "+e.revision,
      "Source repository: "+s.repository,
      "Source commit: "+s.commit,
      "Source tree: "+s.tree,
      "https://github.com/"+s.repository+"/commit/"+s.commit,
      sourceUrl(s.repository,s.commit,path));
    if(s.stage_tag)lines.push("Reviewed stage tag (commit above is authoritative): "+s.stage_tag,
      "https://github.com/"+s.repository+"/tree/"+s.stage_tag);
    lines.push("Materialization: "+m.kind,
      "Source inventory SHA-256: "+e.source_inventory.sha256,
      "Manifest SHA-256: "+e.expected.manifest_sha256,
      "Artifact SHA-256: "+e.expected.artifact_sha256,
      "Base module SHA-256: "+e.expected.base_module_sha256);
    if(!e.dependencies.length)lines.push("Reviewed external Go modules: none");
    else for(const dep of [...e.dependencies].sort((a,b)=>order(depKey(a),depKey(b))))
      lines.push("Reviewed external Go module: "+dep.module_path+" "+dep.version+" SHA-256 "+dep.sha256);
  }
  lines.push("","Separate external source licenses:");
  for(const item of [...notices.source_licenses].sort((a,b)=>order(a.license.notice_file,b.license.notice_file))){
    const l=item.license;
    lines.push("",item.repository,
      "Applies to reviewed source snapshots:",
      ...[...item.source_commits].sort().map(c=>"https://github.com/"+item.repository+"/commit/"+c),
      "License supplied separately from frozen artifacts; no change to frozen source bytes:",
      "https://github.com/"+item.repository+"/commit/"+l.commit,
      "License SHA-256: "+l.sha256,
      "/runner-notices/"+l.notice_file);
  }
  lines.push("","ForgeLab repository:",
    "https://github.com/bruceblink/forgelab",
    "Repository visibility alone is not a license or a complete corresponding-source offer.",
    "",
    "Runner v2: fixed Go compiler, linker, trusted edit checker and compiled packages.",
    "Go distribution: "+runtime.go_version+" ("+runtime.target+")",
    "Distribution SHA-256: "+runtime.go_distribution_sha256,
    "https://go.dev/dl/",
    "https://github.com/golang/go/tree/"+runtime.go_version);
  for(const row of sortedNotices(notices.go.notices))lines.push("/runner-notices/"+row.name);
  lines.push("","Reviewed dependency source archives:");
  for(const dep of [...notices.dependencies].sort((a,b)=>order(depKey(a),depKey(b)))){
    lines.push("",dep.module_path+" "+dep.version,
      "https://proxy.golang.org/"+dep.module_path+"/@v/"+dep.version+".zip",
      "Archive SHA-256: "+dep.sha256);
    for(const row of sortedNotices(dep.notices))lines.push("/runner-notices/"+row.name);
  }
  lines.push("","Browser dependency notices (generated from the frozen installed packages):",
    "/THIRD-PARTY-BROWSER.md","",
    "This notice supplements the upstream notices; it does not establish that",
    "the complete corresponding source of GPL-covered binaries is available.");
  const result=lines.join("\n")+"\n";
  const exactLines=new Set(lines);
  for(const line of notices.required_index_lines)check(exactLines.has(line),"missing reviewed notice/source reference");
  check(Buffer.byteLength(result)<=262144,"source index byte budget");
  return result;
}
async function readJSON(path,cap){
  const st=await lstat(path);
  check(st.isFile()&&st.size>0&&st.size<=cap,"invalid source evidence file");
  const bytes=await readFile(path);
  check(bytes.byteLength===st.size,"changed source evidence file");
  return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
}
export function verifyIndexedCatalog(declarations,catalog){
  check(Array.isArray(catalog)&&catalog.length===declarations.length,"source index catalog set mismatch");
  for(const [i,e] of declarations.entries()){
    const b=catalog[i]?.binding;
    check(b&&b.experiment===e.experiment&&b.revision===e.revision&&
      b.manifest_sha256===e.expected.manifest_sha256&&
      Object.keys(e.source).every(k=>b.source?.[k]===e.source[k]),
      "source index catalog identity mismatch");
  }
}
export function verifyIndexedRunners(declarations,runners){
  check(Array.isArray(runners)&&runners.length===declarations.length,"source index runner set mismatch");
  for(const [i,e] of declarations.entries()){
    const r=runners[i];
    check(r&&r.experiment===e.experiment&&r.revision===e.revision&&
      Object.keys(e.expected).every(k=>r[k]===e.expected[k]),"source index runner identity mismatch");
  }
}
export async function loadProductSourcePlan(){
  const [declarations,notices,lock,provenance]=await Promise.all([
    loadReviewedExperiments(),loadRunnerNotices(),
    readJSON(join(root,"runner/platform-environment.lock.json"),262144),
    readJSON(join(root,"docs/audits/source-provenance-unkernel-v0.3.0-261129-61519ce-20261201.json"),4194304)
  ]);
  verifyIndexedCatalog(declarations,compiled);
  return {declarations,text:renderProductSourceIndex(declarations,notices,lock,provenance)};
}
export async function loadProductSourceIndex(){
  return (await loadProductSourcePlan()).text;
}
export function verifyProductSourceIndex(actual,expected){
  check(Buffer.isBuffer(actual)&&actual.equals(Buffer.from(expected,"utf8")),"generated source index differs from reviewed product set");
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  check(process.argv.length===2,"usage: node scripts/product-source-index.mjs");
  process.stdout.write(await loadProductSourceIndex());
}
