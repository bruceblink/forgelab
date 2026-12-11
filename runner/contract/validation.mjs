// G1 contract component: data-only validation, no execution or resource loading.
// No production import until the unified Runner transition is accepted.
import manifestSchema from "./schema/manifest.schema.json" with {type:"json"};
import requestSchema from "./schema/request.schema.json" with {type:"json"};
import eventSchema from "./schema/event.schema.json" with {type:"json"};
import errorMap from "./schema/error-map.json" with {type:"json"};

const encoder = new TextEncoder();
const MAX_BYTES = 262144, MAX_DEPTH = 24, MAX_NODES = 100000;
const hex = b => [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");
export const sha256 = async b => hex(await globalThis.crypto.subtle.digest("SHA-256",b));
export class ContractError extends Error {
  constructor(code,detail=""){super(code+(detail?": "+detail:""));this.name="ContractError";this.code=code;}
}
const fail=(code,detail)=>{throw new ContractError(code,detail)};
const assert=(ok,code,detail)=>{if(!ok)fail(code,detail)};
const object=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const ascii=x=>typeof x==="string"&&/^[\x20-\x7e]*$/.test(x);
const scalarString=x=>typeof x==="string"&&!( /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(x) );
// Strict Manifest parser. The public structured request is NOT this ASCII codec.
export function parseManifestBytes(bytes) {
  assert(bytes instanceof Uint8Array,"MANIFEST_ENCODING");
  assert(bytes.byteLength<=MAX_BYTES,"MANIFEST_SIZE");
  assert(!(bytes[0]===239&&bytes[1]===187&&bytes[2]===191),"MANIFEST_ENCODING");
  let s;try{s=new TextDecoder("utf-8",{fatal:true}).decode(bytes)}catch{fail("MANIFEST_ENCODING")}
  let i=0,nodes=0;
  const ws=()=>{while(i<s.length&&" \r\n\t".includes(s[i]))i++};
  function str(){
    assert(s[i]==='"',"JSON_SYNTAX");const start=i++;
    while(i<s.length){const c=s[i++];if(c==="\\"){i++;continue}if(c==='"'){
      let x;try{x=JSON.parse(s.slice(start,i))}catch{fail("JSON_SYNTAX")}
      assert(ascii(x),"SCHEMA","Manifest strings must be printable ASCII");return x;
    }}fail("JSON_SYNTAX");
  }
  function value(depth){
    assert(depth<=MAX_DEPTH&&++nodes<=MAX_NODES,"LIMIT","JSON complexity");
    ws();const c=s[i];
    if(c==="{"){
      const o=Object.create(null);i++;ws();if(s[i]==="}"){i++;return o}
      while(true){ws();const k=str();assert(!Object.hasOwn(o,k),"DUPLICATE_KEY",k);
        ws();assert(s[i++]===":","JSON_SYNTAX");o[k]=value(depth+1);ws();
        const end=s[i++];if(end==="}")return o;assert(end===",","JSON_SYNTAX");
      }
    }
    if(c==="["){
      const a=[];i++;ws();if(s[i]==="]"){i++;return a}
      while(true){a.push(value(depth+1));ws();const end=s[i++];if(end==="]")return a;assert(end===",","JSON_SYNTAX")}
    }
    if(c==='"')return str();
    if(s.startsWith("true",i)){i+=4;return true}
    if(s.startsWith("false",i)){i+=5;return false}
    if(s.startsWith("null",i))fail("SCHEMA","null not allowed in Manifest");
    if(c!==undefined&&/[0-9-]/.test(c)){
      const start=i;while(i<s.length&&!/[ \r\n\t,\]}]/.test(s[i]))i++;
      const token=s.slice(start,i);
      assert(/^(0|[1-9][0-9]*)$/.test(token)&&token.length<=16,"INVALID_NUMBER");
      const number=Number(token);assert(Number.isSafeInteger(number),"INVALID_NUMBER");return number;
    }fail("JSON_SYNTAX");
  }
  const m=value(0);ws();assert(i===s.length,"JSON_SYNTAX");assert(object(m),"SCHEMA");return m;
}
// Restricted structural schema evaluator. All keywords used by the checked-in
// schemas are explicit; unknown schema keywords fail as developer errors.
const supported=new Set(["$schema","title","$defs","$ref","type","properties","required","additionalProperties","items","minimum","maximum","minLength","maxLength","minItems","maxItems","enum","const","pattern"]);
function schemaCheck(schema,x,root=schema,path="$"){
  for(const k of Object.keys(schema))if(!supported.has(k))throw Error("unsupported schema keyword "+k);
  if(schema.$ref){
    const name=schema.$ref.replace(/^#\/\$defs\//,"");
    if(!Object.hasOwn(root.$defs??{},name))throw Error("unknown local schema ref");
    if(name==="path"&&typeof x==="string")assert(pathOK(x),"PATH",path);
    return schemaCheck(root.$defs[name],x,root,path);
  }
  if(Object.hasOwn(schema,"const")){
    const budget=path.startsWith("$.limits.")&&typeof x==="number";
    assert(x===schema.const,budget?"LIMIT":"SCHEMA",path);
  }
  if(schema.enum)assert(schema.enum.includes(x),"SCHEMA",path);
  const kinds=Array.isArray(schema.type)?schema.type:[schema.type];
  if(schema.type){
    const valid=kinds.some(t=>t==="object"?object(x):t==="array"?Array.isArray(x):t==="integer"?Number.isSafeInteger(x):t==="null"?x===null:typeof x===t);
    assert(valid,"SCHEMA",path);
  }
  if(typeof x==="string"){
    assert(scalarString(x),"SCHEMA",path);
    if(schema.pattern)assert(new RegExp(schema.pattern,"u").test(x),"SCHEMA",path);
    if(schema.minLength!==undefined)assert([...x].length>=schema.minLength,"SCHEMA",path);
    if(schema.maxLength!==undefined)assert([...x].length<=schema.maxLength,"LIMIT",path);
  }
  if(typeof x==="number"){
    if(schema.minimum!==undefined)assert(x>=schema.minimum,"LIMIT",path);
    if(schema.maximum!==undefined)assert(x<=schema.maximum,"LIMIT",path);
  }
  if(Array.isArray(x)){
    if(schema.minItems!==undefined)assert(x.length>=schema.minItems,"SCHEMA",path);
    if(schema.maxItems!==undefined)assert(x.length<=schema.maxItems,"LIMIT",path);
    if(schema.items)for(let i=0;i<x.length;i++)schemaCheck(schema.items,x[i],root,path+"["+i+"]");
  }
  if(object(x)&&schema.properties){
    for(const k of schema.required??[])assert(Object.hasOwn(x,k),"SCHEMA",path+"."+k);
    for(const k of Object.keys(x).sort()){
      if(!Object.hasOwn(schema.properties,k)){assert(schema.additionalProperties!==false,"SCHEMA",path+"."+k);continue}
      schemaCheck(schema.properties[k],x[k],root,path+"."+k);
    }
  }
}
const cmp=(a,b)=>a<b?-1:a>b?1:0;
const sortBy=(a,k)=>[...a].sort((x,y)=>cmp(k(x),k(y)));
const sorted=a=>[...a].sort(cmp);
const equal=(a,b)=>canonical(a)===canonical(b);
export function canonical(v){
  if(Array.isArray(v))return "["+v.map(canonical).join(",")+"]";
  if(object(v))return "{"+Object.keys(v).sort(cmp).map(k=>JSON.stringify(k)+":"+canonical(v[k])).join(",")+"}";
  return JSON.stringify(v);
}
const bytes=v=>encoder.encode(v);
const candidates=new WeakMap();
const boundCandidates=new WeakSet();
function deepFreeze(x){
  if(x&&typeof x==="object"){for(const v of Object.values(x))deepFreeze(v);Object.freeze(x)}
  return x;
}
function indexesOf(c){const v=candidates.get(c);assert(v,"SCHEMA","unrecognized candidate");return v}

const unique=(a,key,detail)=>{
  const seen=new Map();for(const x of sortBy(a,key)){const k=key(x);assert(!seen.has(k),"DUPLICATE_ID",detail+":"+k);seen.set(k,x)}return seen;
};
const distinct=(a,name)=>unique(a,x=>x,name);
const pathOK=p=>p.length>0&&p.length<=512&&p.split("/").every(s=>/^[A-Za-z0-9._-]+$/.test(s)&&s!=="."&&s!==".."&&!s.endsWith("."));
const importOK=p=>p.length>0&&p!=="C"&&p.split("/").every(s=>/^[A-Za-z0-9._~-]+$/.test(s)&&s!=="."&&s!==".."&&!s.startsWith(".")&&!s.endsWith("."));
const below=(p,root)=>p===root||p.startsWith(root+"/");
const sameSet=(a,b)=>equal(sorted(a),sorted(b));
const id=x=>x.id;
const imp=x=>x.import_path;
const mod=x=>x.module_path;
const file=x=>x.path;
const pkg=x=>x.package;
const idx=x=>x.index;
const prefixes={source:"src",fixture:"src",tool:"tool",archive:"deps",recipe:"recipe",provenance:"provenance"};
function normalize(m){
  return {...m,editable_files:sorted(m.editable_files),artifact:{...m.artifact,chunks:sortBy(m.artifact.chunks,idx)},
    files:sortBy(m.files,file),modules:sortBy(m.modules,mod),
    archives:sortBy(m.archives,imp).map(a=>({...a,imports:sorted(a.imports)})),
    packages:sortBy(m.packages,imp).map(p=>({...p,go_files:sorted(p.go_files),test_files:sorted(p.test_files),xtest_files:sorted(p.xtest_files)})),
    compile_units:sortBy(m.compile_units,id).map(u=>({...u,files:sorted(u.files),imports:sortBy(u.imports,imp)})),
    test_targets:sortBy(m.test_targets,pkg).map(t=>({...t,checks:sorted(t.checks)}))};
}
function topo(graph){
  const deps=new Map([...graph].map(([k,v])=>[k,new Set(v)])),order=[];
  while(deps.size){
    const next=sorted([...deps].filter(([,v])=>v.size===0).map(([k])=>k))[0];
    assert(next!==undefined,"CYCLE");
    deps.delete(next);order.push(next);for(const v of deps.values())v.delete(next);
  }return order;
}
function structure(m){
  // Distinguish fixed-version binding from generic malformed field types.
  if(object(m)&&Number.isSafeInteger(m.schema_version)&&m.schema_version!==2)fail("BINDING_MISMATCH");
  if(object(m)&&typeof m.canonicalization==="string"&&m.canonicalization!=="FL-CJSON-1")fail("BINDING_MISMATCH");
  if(object(m?.toolchain)&&object(m?.unkernel)&&typeof m.toolchain.version==="string"&&typeof m.unkernel.release==="string"){
    const known=["version","target","goarm64","cgo_enabled","distribution_sha256"];
    const expected=manifestSchema.$defs.toolchain.properties;
    for(const k of known)if(Object.hasOwn(m.toolchain,k)&&typeof m.toolchain[k]===typeof expected[k].const&&m.toolchain[k]!==expected[k].const)fail("BINDING_MISMATCH",k);
    for(const k of Object.keys(m.unkernel))if(manifestSchema.$defs.unkernel.properties[k]?.const!==undefined&&typeof m.unkernel[k]==="string"&&m.unkernel[k]!==manifestSchema.$defs.unkernel.properties[k].const)fail("BINDING_MISMATCH",k);
  }
  schemaCheck(manifestSchema,m);
  assert(Number(m.toolchain.language.slice(4))<=27,"BINDING_MISMATCH","language");
  assert(importOK(m.module_path),"SCHEMA","module_path");
  const files=unique(m.files,file,"file"),modules=unique(m.modules,mod,"module"),archives=unique(m.archives,imp,"archive"),packages=unique(m.packages,imp,"package"),units=unique(m.compile_units,id,"compile unit"),targets=unique(m.test_targets,pkg,"test target");
  const lookup=(p,role,code="SCHEMA")=>{assert(pathOK(p),"PATH",p);const f=files.get(p);assert(f&&f.role===role,code,p);return f};
  // Check every ancestor as well as every leaf. Two distinct filenames
  // under "app" and "App" still collide on a case-folded filesystem.
  const folded=new Map();
  for(const f of sortBy(m.files,file)){
    assert(pathOK(f.path)&&f.path.startsWith(prefixes[f.role]+"/"),"PATH",f.path);
    const segments=f.path.split("/");
    let spelling="";
    for(let i=0;i<segments.length;i++){
      spelling+= (i?"/":"")+segments[i];
      const lower=spelling.toLowerCase(),directory=i<segments.length-1;
      const prior=folded.get(lower);
      assert(!prior||prior.spelling===spelling,"PATH","case collision: "+spelling);
      assert(!prior||prior.directory&&directory,"PATH","file/directory collision: "+spelling);
      if(!prior)folded.set(lower,{spelling,directory});
    }
  }
  assert(m.files.reduce((n,f)=>n+f.bytes,0)<=m.limits.expanded_bytes,"LIMIT","expanded bytes");
  lookup("src/go.mod","source");lookup(m.source.provenance_file,"provenance");
  lookup(m.toolchain.compiler_file,"tool");lookup(m.toolchain.linker_file,"tool");assert(m.toolchain.compiler_file!==m.toolchain.linker_file,"SCHEMA","tool identity");
  const chunks=unique(m.artifact.chunks,idx,"chunk");
  assert([...chunks.keys()].every((k,i)=>k===i),"SCHEMA","chunk sequence");
  assert(m.artifact.chunks.reduce((n,c)=>n+c.bytes,0)===m.artifact.bytes,"SCHEMA","chunk total");
  for(const x of modules.values()){
    assert(importOK(x.module_path)&&x.module_path!==m.module_path&&x.module_path!=="std"&&/^v[0-9]+\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.+-]+)?$/.test(x.version),"SCHEMA","module identity");
    lookup(x.provenance_file,"provenance");
  }
  distinct(m.archives.map(a=>a.file),"archive file");
  for(const a of archives.values()){
    assert(importOK(a.import_path)&&a.import_path!=="unsafe"&&!packages.has(a.import_path),"SCHEMA","archive import path");
    if(a.kind==="std")assert(a.module_path==="std"&&a.version==="go1.27.4","BINDING_MISMATCH","std archive");
    else assert(modules.get(a.module_path)?.version===a.version&&below(a.import_path,a.module_path),"SCHEMA","archive module");
    distinct(a.imports,"archive import");
  }
  const allSource=new Set(),editable=new Set();
  for(const p of packages.values()){
    assert(importOK(p.import_path)&&below(p.import_path,m.module_path)&&p.dir==="src"+p.import_path.slice(m.module_path.length)&&pathOK(p.dir),"SCHEMA","package path");
    assert(/^[A-Za-z_][A-Za-z0-9_]*$/.test(p.name)&&p.name!=="main"&&p.name!=="_","SCHEMA","package name");
    for(const key of ["go_files","test_files","xtest_files"]){
      distinct(p[key],key);
      for(const f of sorted(p[key])){
        lookup(f,"source");assert(f.startsWith(p.dir+"/")&&!f.slice(p.dir.length+1).includes("/")&&f.endsWith(".go"),"SCHEMA","package file");
        assert((key==="go_files")===!f.endsWith("_test.go"),"SCHEMA","test classification");
        assert(!allSource.has(f),"DUPLICATE_ID",f);allSource.add(f);if(key==="go_files")editable.add(f);
      }
    }
  }
  // A source file must be covered by a package and its compile units.
  // Until the trusted Go inventory can prove exclusions, fail closed for
  // unreferenced .go source (including files that merely look inactive).
  // Fixture-role files, e.g. testdata, are not active Go compilation inputs.
  for(const f of sortBy(m.files,file)){
    if(f.role==="source"&&f.path.endsWith(".go"))assert(allSource.has(f.path),"SCHEMA","unreferenced Go source: "+f.path);
  }
  distinct(m.editable_files,"editable path");
  for(const p of sorted(m.editable_files)){assert(pathOK(p),"PATH",p);assert(editable.has(p),"SCHEMA","editable file")}
  const variants=new Map();
  for(const u of units.values()){
    const p=packages.get(u.package);assert(p,"SCHEMA","unit package");
    const key=u.package+"\0"+u.kind;assert(!variants.has(key),"DUPLICATE_ID","unit variant");variants.set(key,u);
    lookup(u.importcfg,"recipe");distinct(u.files,"unit files");unique(u.imports,imp,"unit import");
    const expect=u.kind==="package"?p.go_files:u.kind==="internal_test"?[...p.go_files,...p.test_files]:u.kind==="external_test"?p.xtest_files:null;
    if(expect){assert(expect.length>0&&sameSet(u.files,expect),"SCHEMA","unit files");for(const f of u.files)lookup(f,"source")}
    else {for(const f of u.files)lookup(f,"recipe");assert(u.compiler_path==="main","SCHEMA","testmain identity")}
    if(u.kind==="package"||u.kind==="internal_test")assert(u.compiler_path===u.package,"SCHEMA","unit compiler identity");
    if(u.kind==="external_test")assert(u.compiler_path===u.package+"_test","SCHEMA","external compiler identity");
  }
  let checkCount=0;
  for(const p of packages.values()){
    for(const [kind,wanted] of [["package",true],["internal_test",p.test_files.length>0],["external_test",p.xtest_files.length>0],["testmain",p.test_files.length+p.xtest_files.length>0]]){
      assert(variants.has(p.import_path+"\0"+kind)===wanted,"SCHEMA","missing/unexpected "+kind);
    }
    const needs=p.test_files.length+p.xtest_files.length>0;assert(targets.has(p.import_path)===needs,"SCHEMA","test target coverage");
  }
  for(const t of targets.values()){
    assert(packages.has(t.package)&&variants.get(t.package+"\0testmain")?.id===t.main_unit,"SCHEMA","testmain binding");
    lookup(t.linkcfg,"recipe");distinct(t.checks,"test check");checkCount+=t.checks.length;
  }
  assert(checkCount<=512,"LIMIT","checks");
  return {files,archives,packages,units,targets};
}
// Dependency checks are deliberately separate from Manifest structure.
// The runtime entry sequence is verifyBinding -> verifyArtifact. A digest
// mismatch, missing chunk or corrupt artifact must not be masked by a graph
// error from the untrusted input. Diagnostic manifestCandidate remains strict.
function dependencyOrder(indexes){
  if(indexes.order)return indexes.order;
  const {files,archives,units}=indexes;
  for(const a of archives.values()){
    assert(files.get(a.file)?.role==="archive","ARCHIVE_MISSING",a.file);
    for(const i of sorted(a.imports))assert(i==="unsafe"||archives.has(i),"IMPORT_UNBOUND",i);
  }
  topo(new Map([...archives].map(([k,a])=>[k,a.imports.filter(i=>i!=="unsafe")])));
  for(const u of units.values()){
    for(const a of sortBy(u.imports,imp)){
      if(a.provider==="builtin")assert(a.import_path==="unsafe"&&a.target==="unsafe","IMPORT_UNBOUND");
      else if(a.provider==="archive")assert(a.import_path===a.target&&archives.has(a.target),"IMPORT_UNBOUND",a.target);
      else {
        const dep=units.get(a.target);assert(dep&&dep.compiler_path===a.import_path&&dep.kind!=="testmain","IMPORT_UNBOUND",a.target);
        assert(!(u.kind==="internal_test"&&dep.package===u.package&&dep.kind==="package"),"IMPORT_UNBOUND","internal self copy");
      }
    }
  }
  indexes.order=Object.freeze(topo(new Map([...units].map(([k,u])=>[k,u.imports.filter(a=>a.provider==="unit").map(a=>a.target)]))));
  return indexes.order;
}
async function prepareManifest(raw){
  const m=parseManifestBytes(raw);
  const indexes=structure(m);
  const normalized=normalize(m);
  const canonicalBytes=bytes(canonical(normalized));
  deepFreeze(m);deepFreeze(normalized);
  const manifestSha256=await sha256(canonicalBytes);
  // Candidate identity only. No trust until registry comparison.
  const result=Object.freeze({manifest:normalized,manifestSha256,
    get canonicalBytes(){return canonicalBytes.slice()},
    // Diagnostic graph view only; execution must consume verifiedArtifact.order.
    get order(){return dependencyOrder(indexes)}});
  candidates.set(result,indexes);
  return result;
}
export async function manifestCandidate(raw){
  const c=await prepareManifest(raw);
  dependencyOrder(indexesOf(c));
  return c;
}
// Bind structure/identity only. Dependency validation and artifact release
// follow in verifyArtifact. Never treat this object as executable input.
export async function verifyBinding(raw,binding){
  binding=structuredClone(binding);
  const c=await prepareManifest(raw);
  assert(binding&&c.manifestSha256===binding.manifest_sha256,"MANIFEST_DIGEST");
  for(const k of ["experiment","revision","module_path"])assert(c.manifest[k]===binding[k],"BINDING_MISMATCH",k);
  for(const k of ["source","limits","editable_files"])assert(equal(c.manifest[k],binding[k]),"BINDING_MISMATCH",k);
  const indexes=indexesOf(c);
  for(const [k,want] of [["units",sorted([...indexes.units.keys()])],["packages",sorted([...indexes.packages.keys()])],["targets",sorted([...indexes.targets.keys()])],["checks",sorted(c.manifest.test_targets.flatMap(t=>t.checks.map(n=>t.package+"::"+n)))]]){
    assert(equal(binding[k],want),"BINDING_MISMATCH",k);
  }
  boundCandidates.add(c);
  return c;
}
async function providerPath(a){
  if(a.provider==="archive")return "/tmp/forgelab/input/"+a.file;
  return "/tmp/forgelab/out/"+await sha256(bytes(a.id))+".a";
}
async function cfg(entries){let s="";for(const [p,a] of sortBy([...entries],x=>x[0]))s+="packagefile "+p+"="+await providerPath(a)+"\n";return bytes(s)}
export async function verifyRecipes(c){
  const indexes=indexesOf(c);
  dependencyOrder(indexes);
  const bind=(m,p,a)=>{const previous=m.get(p);assert(!previous||previous.provider===a.provider&&(a.provider==="archive"?previous.file===a.file:previous.id===a.id),"LINK_IDENTITY_CONFLICT",p);m.set(p,a)};
  const direct=u=>u.imports.filter(a=>a.provider!=="builtin").map(a=>[a.import_path,a.provider==="archive"?{provider:"archive",file:indexes.archives.get(a.target).file}:{provider:"unit",id:a.target}]);
  const match=async (p,b)=>{const f=indexes.files.get(p);assert(f&&f.bytes===b.byteLength&&f.sha256===await sha256(b),"RECIPE_MISMATCH",p)};
  for(const u of c.manifest.compile_units)await match(u.importcfg,await cfg(new Map(direct(u))));
  for(const t of c.manifest.test_targets){
    const links=new Map(),seen=new Set();
    function archive(p){if(p==="unsafe")return;const a=indexes.archives.get(p);assert(a,"IMPORT_UNBOUND",p);bind(links,p,{provider:"archive",file:a.file});if(seen.has("a:"+p))return;seen.add("a:"+p);for(const k of a.imports)archive(k)}
    function unit(uid){if(seen.has("u:"+uid))return;seen.add("u:"+uid);const u=indexes.units.get(uid);for(const [p,a] of direct(u)){bind(links,p,a);if(a.provider==="archive")archive(p);else unit(a.id)}}
    unit(t.main_unit);archive("runtime");await match(t.linkcfg,await cfg(links));
  }
  return true;
}
export async function moduleDigest(c,edits=[]){
  indexesOf(c);
  const files=c.manifest.files.filter(f=>["source","fixture"].includes(f.role)).map(({path,bytes,sha256})=>({path,bytes,sha256}));
  const lookup=new Map(files.map(f=>[f.path,f]));
  assert(Array.isArray(edits)&&edits.length<=64,"EDIT_LIMIT");
  for(const e of edits)assert(object(e)&&sameSet(Object.keys(e),["path","source"])&&c.manifest.editable_files.includes(e.path)&&scalarString(e.source),"EDIT_PATH");
  assert(new Set(edits.map(e=>e.path)).size===edits.length,"EDIT_DUPLICATE");
  // Snapshot all replacement bytes before hashing; edits and the total
  // expanded workspace budget are separate limits. This is still a
  // projection, not actual Guest readback or a Go source proof.
  let editBytes=0,expanded=c.manifest.files.reduce((n,f)=>n+f.bytes,0);
  const replacements=[];
  for(const e of edits){
    assert(e.source.length<=65536,"EDIT_LIMIT");
    const b=bytes(e.source),f=lookup.get(e.path);
    editBytes+=b.byteLength;
    assert(editBytes<=65536,"EDIT_LIMIT");
    expanded+=b.byteLength-f.bytes;
    replacements.push({f,b});
  }
  assert(expanded<=c.manifest.limits.expanded_bytes,"EDIT_EXPANDED_LIMIT");
  for(const {f,b} of replacements){f.bytes=b.byteLength;f.sha256=await sha256(b)}
  return sha256(bytes(canonical({module_path:c.manifest.module_path,files:sortBy(files,file)})));
}
export function validateRequest(req,registry,active=false){
  const keys=["contract_version","run_id","experiment","revision","timeout_ms","edits"];
  assert(object(req)&&sameSet(Object.keys(req),keys)&&Number.isSafeInteger(req.contract_version)&&scalarString(req.run_id)&&req.run_id.trim().length>0&&bytes(req.run_id).byteLength<=128&&scalarString(req.experiment)&&scalarString(req.revision)&&Number.isSafeInteger(req.timeout_ms)&&Array.isArray(req.edits),"REQUEST_SCHEMA");
  for(const e of req.edits)assert(object(e)&&sameSet(Object.keys(e),["path","source"])&&scalarString(e.path)&&scalarString(e.source),"REQUEST_SCHEMA");
  assert(req.contract_version===2,"CONTRACT_VERSION");
  const entry=registry.find(r=>r.experiment===req.experiment&&r.revision===req.revision);assert(entry,"UNKNOWN_EXPERIMENT");
  assert(req.timeout_ms>=1000&&req.timeout_ms<=120000&&req.timeout_ms<=entry.limits.timeout_ms,"TIMEOUT_LIMIT");
  for(const e of req.edits)assert(entry.editable_files.includes(e.path),"EDIT_PATH");
  assert(new Set(req.edits.map(e=>e.path)).size===req.edits.length,"EDIT_DUPLICATE");
  assert(req.edits.length<=64&&req.edits.reduce((n,e)=>n+bytes(e.source).byteLength,0)<=65536,"EDIT_LIMIT");
  assert(!active,"RUN_BUSY");schemaCheck(requestSchema,req);return entry;
}
export function errorFor(code){const x=Object.hasOwn(errorMap.request,code)?errorMap.request[code]:Object.hasOwn(errorMap.terminal,code)?errorMap.terminal[code]:null;assert(x,"SCHEMA","unknown error code");return {...x}}
export function validateEventShape(event){
  try{schemaCheck(eventSchema,event)}catch(e){if(e instanceof ContractError)fail("RESULT_INVALID",e.message);throw e}
  const r=event.result,hasResult=Object.hasOwn(event,"result"),hasError=Object.hasOwn(event,"error");
  if(["queued","running"].includes(event.state)){assert(!hasResult&&!hasError,"RESULT_INVALID");return}
  if(hasError){assert(event.state==="failed"&&!hasResult,"RESULT_INVALID");return}
  assert(hasResult,"RESULT_INVALID");const provenance=["manifest_sha256","module_path","source","toolchain","unkernel"];
  assert(provenance.every(k=>Object.hasOwn(r,k))||provenance.every(k=>!Object.hasOwn(r,k)),"RESULT_INVALID");
  const chain=["manifest_sha256","artifact_sha256","base_module_sha256","effective_module_sha256"];
  for(let i=1;i<chain.length;i++)assert(!Object.hasOwn(r,chain[i])||Object.hasOwn(r,chain[i-1]),"RESULT_INVALID");
  const stateFor=(state,code,hash)=>{if(state==="compiled"||state==="linked")assert(code===0&&typeof hash==="string","RESULT_INVALID");else {assert(hash===undefined,"RESULT_INVALID");if(state==="not_run"||state==="interrupted")assert(code===null,"RESULT_INVALID")}};
  for(const u of r.compile_units)stateFor(u.state,u.exit_code,u.sha256);
  for(const b of r.test_binaries){stateFor(b.link_state,b.link_exit_code,b.sha256);if(b.test_state==="passed")assert(b.link_state==="linked"&&b.test_exit_code===0,"RESULT_INVALID");if(b.test_state==="failed"||b.test_state==="interrupted")assert(b.link_state==="linked","RESULT_INVALID");if(b.test_state==="failed")assert(b.test_exit_code!==0,"RESULT_INVALID");if(b.test_state==="not_run"||b.test_state==="interrupted")assert(b.test_exit_code===null,"RESULT_INVALID")}
  for(const [list,key] of [[r.compile_units,id],[r.test_binaries,pkg],[r.checks,x=>x.name]]){const ids=list.map(key);assert(sameSet(ids,sorted(new Set(ids)))&&equal(ids,sorted(ids)),"RESULT_INVALID")}
  if(event.state==="succeeded"){
    assert(r.reason==="accepted"&&!Object.hasOwn(r,"failure_phase")&&!Object.hasOwn(r,"error_code")&&!Object.hasOwn(r,"cause_reason")&&chain.every(k=>Object.hasOwn(r,k))&&r.exit_code===0&&r.toolchain_verified&&r.compile_units.length>0&&r.compile_units.every(u=>u.state==="compiled")&&r.test_binaries.length>0&&r.test_binaries.every(b=>b.link_state==="linked"&&b.test_state==="passed")&&r.checks.length>0&&r.checks.every(c=>c.state==="passed")&&!r.output_truncated&&r.cleanup.guest_stop==="stopped"&&r.cleanup.worker_terminate==="called","RESULT_INVALID");
  } else {const mapping=errorMap.terminal[r.error_code];assert(mapping&&mapping.state===event.state&&mapping.reason===r.reason&&mapping.failure_phase===r.failure_phase,"RESULT_INVALID");assert(!Object.hasOwn(r,"cause_reason")||r.reason==="cleanup_error","RESULT_INVALID")}
  // Shape and local consistency only. G4 must bind to observed raw target ranges,
  // registry, actual process exits, and the terminal latch; never accept this alone.
}

// Pure checks of host-provided observations; not an execution attestation.
const invalid=(ok,detail)=>assert(ok,"RESULT_INVALID",detail);
const exactKeys=(x,keys)=>object(x)&&sameSet(Object.keys(x),keys);
const decodeOutput=b=>new TextDecoder("utf-8",{ignoreBOM:true}).decode(b);

function registeredManifest(c,binding){
  invalid(c&&boundCandidates.has(c),"manifest not registry-verified");
  invalid(binding.manifest_sha256===c.manifestSha256,"registry manifest");
  const m=c.manifest;
  for(const k of ["experiment","revision","module_path","source","limits","editable_files"])
    invalid(equal(binding[k],m[k]),"registry "+k);
  const expected={units:m.compile_units.map(id),packages:m.packages.map(imp),targets:m.test_targets.map(pkg),
    checks:sorted(m.test_targets.flatMap(t=>t.checks.map(n=>t.package+"::"+n)))};
  for(const k of Object.keys(expected))invalid(equal(binding[k],expected[k]),"registry "+k);
  return m;
}
function expectedChecks(binding){
  invalid(Array.isArray(binding.checks)&&binding.checks.length<=512&&Array.isArray(binding.targets),"registry checks");
  invalid(new Set(binding.checks).size===binding.checks.length&&equal(binding.checks,sorted(binding.checks)),"registry check set");
  return binding.checks.map(name=>{
    invalid(typeof name==="string","check identity");
    const parts=name.split("::");
    invalid(parts.length===2&&binding.targets.includes(parts[0])&&/^Test[A-Za-z0-9_]+$/.test(parts[1]),"check identity");
    return {name,package:parts[0],test:parts[1]};
  });
}
function registeredArrays(r,binding){
  for(const [actual,want,key] of [[r.compile_units,binding.units,id],[r.test_binaries,binding.targets,pkg],[r.checks,binding.checks,x=>x.name]])
    invalid(Array.isArray(want)&&equal(actual.map(key),want),"registry result set");
  expectedChecks(binding);
}

// Input targets are the schema-validated target state records. Each supplied
// range belongs to one observed started target. Invalid ranges are result
// contradictions; no compile/log range can substitute for a test range.
export function deriveTestEvidence(binding,targets,raw,ranges){
  invalid(raw instanceof Uint8Array&&raw.byteLength<=65536,"raw output budget");
  invalid(Array.isArray(targets)&&equal(targets.map(pkg),binding.targets),"target set");
  const defs=expectedChecks(binding);
  const observations=new Map(defs.map(c=>[c.name,[]]));
  const byTarget=new Map(targets.map(t=>[t.package,t]));
  invalid(Array.isArray(ranges)&&ranges.length<=targets.length,"ranges");
  let previousEnd=0,previousPackage=null;
  const seen=new Set(),unknown=new Set();
  for(const range of ranges){
    invalid(exactKeys(range,["package","start","end"]),"range fields");
    const {package:p,start,end}=range;
    const target=byTarget.get(p);
    invalid(target&&target.test_state!=="not_run"&&!seen.has(p),"range target");
    invalid(previousPackage===null||cmp(previousPackage,p)<0,"range order");
    invalid(Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&0<=start&&start<=end&&end<=raw.byteLength&&start>=previousEnd,"range bounds");
    previousEnd=end;previousPackage=p;seen.add(p);
    // Go emits newline-terminated top-level records. Never turn a partial
    // trailing line into PASS, or trim subtest indentation.
    const lines=decodeOutput(raw.subarray(start,end)).split("\n");
    lines.pop();
    for(let line of lines){
      if(line.endsWith("\r"))line=line.slice(0,-1);
      const match=/^--- (PASS|FAIL|SKIP): ([^ \t\r\n]+) \([^\r\n()]+\)$/.exec(line);
      if(!match||match[2].includes("/"))continue;
      const name=p+"::"+match[2],states=observations.get(name);
      if(!states){unknown.add(name);continue}
      states.push({PASS:"passed",FAIL:"failed",SKIP:"skipped"}[match[1]]);
    }
  }
  for(const target of targets){
    const confirmed=target.test_state==="passed"||target.test_state==="interrupted"||
      (target.test_state==="failed"&&target.test_exit_code!==null);
    // A failed null exit can be TEST_START (not started) or a lost result.
    invalid(!confirmed||seen.has(target.package),"missing started target range");
  }
  const checks=defs.map(({name})=>{
    const states=observations.get(name);
    return {name,state:states.length===0?"not_run":states.length===1?states[0]:"invalid"};
  });
  return {checks,unknown:sorted(unknown),complete:checks.length>0&&unknown.size===0&&checks.every(c=>c.state==="passed")};
}

function verifyProcessOrder(r,candidate){
  const compiled=r.compile_units.every(u=>u.state==="compiled");
  const linked=r.test_binaries.every(t=>t.link_state==="linked");
  if(r.test_binaries.some(t=>t.link_state!=="not_run"))invalid(compiled,"link before full compile");
  if(r.test_binaries.some(t=>t.test_state!=="not_run"))invalid(linked,"test before full link");
  function prefix(states,success,label){
    let ended=false;
    for(const state of states){
      if(ended)invalid(state==="not_run",label+" after stop");
      if(state!==success)ended=true;
    }
  }
  if(candidate&&r.compile_units.some(u=>u.state!=="not_run")){
    const byID=new Map(r.compile_units.map(u=>[u.id,u.state]));
    let order;
    try{order=candidate.order}catch(e){if(e instanceof ContractError)fail("RESULT_INVALID","execution with invalid dependency graph");throw e}
    prefix(order.map(id=>byID.get(id)),"compiled","compile order");
  }
  prefix(r.test_binaries.map(t=>t.link_state),"linked","link order");
  prefix(r.test_binaries.map(t=>t.test_state),"passed","test order");
  const observed=r.test_binaries.filter(t=>t.test_exit_code!==null);
  invalid(r.exit_code===(observed.length?observed.at(-1).test_exit_code:null),"last observed test exit");
}

/**
 * Validate a terminal public result against its fixed registered run and
 * retained output. The caller supplies its trusted registry, admitted request,
 * null or the immutable object returned by verifyBinding, actual raw bytes,
 * ranges and truncation flag. Do not source these observations from an
 * untrusted Worker's assertions alone. Actual artifact, process, workspace,
 * cleanup and cancellation observations remain G4/G5 responsibilities.
 */
export async function validateRegisteredResult(event,request,binding,candidate,observation){
  invalid(typeof event?.result?.output==="string"&&event.result.output.length<=65536,"public output bound");
  validateEventShape(event);
  const e=structuredClone(event),req=structuredClone(request),b=structuredClone(binding);
  invalid(exactKeys(observation,["raw","ranges","truncated"])&&observation.raw instanceof Uint8Array&&
    observation.raw.byteLength<=65536&&typeof observation.truncated==="boolean","observation");
  const raw=Uint8Array.from(observation.raw),ranges=structuredClone(observation.ranges),truncated=observation.truncated;
  validateEventShape(e);
  invalid(["succeeded","failed","timeout","cancelled"].includes(e.state)&&Object.hasOwn(e,"result")&&!Object.hasOwn(e,"error"),"admitted terminal");
  try{validateRequest(req,[b])}catch(err){if(err instanceof ContractError)fail("RESULT_INVALID","request binding");throw err}
  for(const k of ["contract_version","run_id","experiment","revision"])invalid(e[k]===req[k],"event "+k);
  const r=e.result;
  registeredArrays(r,b);
  const m=candidate===null?null:registeredManifest(candidate,b);
  invalid(Object.hasOwn(r,"manifest_sha256")===Boolean(m),"manifest verification presence");
  if(m){
    const {provenance_file,...source}=m.source;
    const {compiler_file,linker_file,...toolchain}=m.toolchain;
    for(const [k,want] of [["manifest_sha256",candidate.manifestSha256],["module_path",m.module_path],["source",source],["toolchain",toolchain],["unkernel",m.unkernel]])
      invalid(equal(r[k],want),"result "+k);
    if(Object.hasOwn(r,"artifact_sha256"))invalid(r.artifact_sha256===m.artifact.sha256,"artifact digest");
    if(Object.hasOwn(r,"base_module_sha256"))invalid(r.base_module_sha256===await moduleDigest(candidate),"base digest");
    if(Object.hasOwn(r,"effective_module_sha256")){
      let expected;
      try{expected=await moduleDigest(candidate,req.edits)}catch(e){
        if(e instanceof ContractError)fail("RESULT_INVALID","invalid effective workspace: "+e.code);
        throw e;
      }
      invalid(r.effective_module_sha256===expected,"effective digest");
    }
  }
  const anyPhase=r.compile_units.some(u=>u.state!=="not_run")||r.test_binaries.some(t=>t.link_state!=="not_run"||t.test_state!=="not_run");
  invalid(!r.toolchain_verified||Boolean(m)&&Object.hasOwn(r,"base_module_sha256"),"toolchain verification without verified inputs");
  invalid(!anyPhase||Boolean(m)&&r.toolchain_verified&&Object.hasOwn(r,"effective_module_sha256"),"process before verified inputs");
  verifyProcessOrder(r,candidate);
  invalid(r.resource_measurements.output_bytes===raw.byteLength&&r.output===decodeOutput(raw)&&r.output_truncated===truncated,"retained output mismatch");
  const evidence=deriveTestEvidence(b,r.test_binaries,raw,ranges);
  invalid(equal(r.checks,evidence.checks),"check evidence mismatch");
  const cleanup=r.cleanup,stopFailed=cleanup.guest_stop==="failed",workerFailed=cleanup.worker_terminate==="failed";
  invalid(cleanup.worker_terminate!=="not_created"||cleanup.guest_stop==="not_started","cleanup without worker");
  invalid(!(anyPhase||r.toolchain_verified)||cleanup.guest_stop!=="not_started","process or toolchain verification without Guest");
  if(stopFailed||workerFailed){
    invalid(r.reason==="cleanup_error"&&r.error_code===(workerFailed?"WORKER_TERMINATE":"GUEST_STOP")&&Object.hasOwn(r,"cause_reason")&&r.cause_reason!=="cleanup_error","cleanup override");
  }else invalid(r.reason!=="cleanup_error"&&!Object.hasOwn(r,"cause_reason"),"unobserved cleanup failure");
  const reason=r.reason==="cleanup_error"?r.cause_reason:r.reason;
  // Hard-stage evidence cannot be relabelled as an earlier failure.
  // The actual host latch (including cancel/deadline observation) is not here.
  const failureCode=r.reason==="cleanup_error"?null:r.error_code;
  const anyLink=r.test_binaries.some(t=>t.link_state!=="not_run");
  const anyTest=r.test_binaries.some(t=>t.test_state!=="not_run");
  if(["manifest_error","artifact_error","dependency_error"].includes(reason)||failureCode==="GUEST_START")
    invalid(!anyPhase,"late evidence for pre-execution failure");
  if(reason==="compile_error"){
    invalid(!anyLink&&!anyTest&&!r.compile_units.every(u=>u.state==="compiled"),"compile failure after complete compilation or link/test");
    if(["COMPILE_EXIT","COMPILE_START","COMPILE_ARTIFACT"].includes(failureCode))
      invalid(r.compile_units.some(u=>u.state==="failed"),"missing failed compile unit");
  }
  if(reason==="link_error")invalid(!anyTest&&r.test_binaries.some(t=>t.link_state==="failed"),"missing failed link or test after link failure");
  // EXIT describes an observed nonzero or signal exit. A failed state
  // alone is insufficient: START and ARTIFACT have different evidence.
  if(failureCode==="COMPILE_SYNTAX"){
    // A trusted source parser can reject the whole module before compilation,
    // or reject the next unit before its process starts. Never report a syntax
    // failure after successful completion or after an actual compile exit.
    const preflight=r.compile_units.every(u=>u.state==="not_run");
    const unitPreflight=r.compile_units.some(u=>u.state==="failed"&&u.exit_code===null);
    invalid(Boolean(m)&&Object.hasOwn(r,"base_module_sha256")&&(preflight||unitPreflight),"compile syntax without verified input or failed/unstarted unit");
  }
  if(failureCode==="COMPILE_EXIT")
    invalid(r.compile_units.some(u=>u.state==="failed"&&u.exit_code!==null&&u.exit_code!==0),"unconfirmed or zero compile exit");
  if(failureCode==="LINK_EXIT")
    invalid(r.test_binaries.some(t=>t.link_state==="failed"&&t.link_exit_code!==null&&t.link_exit_code!==0),"unconfirmed or zero link exit");
  if(failureCode==="TEST_START")invalid(r.test_binaries.some(t=>t.test_state==="failed"&&t.test_exit_code===null),"missing failed test spawn");
  if(["accepted","incomplete_acceptance","test_error","compile_error","link_error","start_error","dependency_error","artifact_error","manifest_error"].includes(reason)&&
      cleanup.guest_stop!=="not_started"&&!stopFailed)
    invalid(cleanup.guest_stop==="stopped","normal Guest completion not confirmed");

  if(reason==="accepted"||reason==="incomplete_acceptance"){
    invalid(r.exit_code===0&&r.toolchain_verified&&Object.hasOwn(r,"effective_module_sha256")&&
      r.compile_units.length>0&&r.compile_units.every(u=>u.state==="compiled")&&
      r.test_binaries.length>0&&r.test_binaries.every(t=>t.link_state==="linked"&&t.test_state==="passed"),"acceptance before successful hard stages");
    if(reason==="accepted")invalid(evidence.complete&&!truncated,"incomplete success evidence");
    else{
      invalid(truncated||!evidence.complete,"incomplete reason without evidence failure");
      if(r.reason!=="cleanup_error")invalid(r.error_code===(truncated?"OUTPUT_TRUNCATED":"CHECK_EVIDENCE"),"evidence failure priority");
    }
  }
  if(reason==="test_error"){
    invalid(r.exit_code!==null&&r.exit_code!==0&&r.test_binaries.some(t=>t.test_state==="failed"&&t.test_exit_code===r.exit_code),"missing observed test failure");
    if(r.reason!=="cleanup_error")invalid(r.error_code===(r.exit_code===-1?"TEST_SIGNAL":"TEST_EXIT"),"test failure mapping");
  }
  // G4 still verifies real artifact/process/cleanup facts and latches a single
  // terminal state. This data check alone cannot award successful execution.
  return {checks:evidence.checks,unknown:evidence.unknown,complete:evidence.complete};
}

// G1 artifact boundary. These functions operate only on retained bytes; no
// filesystem extraction, mount, fetch, executable permission or Guest launch.
const TAR_BLOCK=512, TAR_END_BLOCKS=21, GZIP_INPUT_BLOCK=4096;
const zeros=b=>b.every(x=>x===0);
const tarLayout=(ok,detail)=>assert(ok,"ARCHIVE_LAYOUT",detail);
function tarText(field){
  const end=field.indexOf(0);
  const value=end===-1?field:field.subarray(0,end);
  tarLayout(end===-1||zeros(field.subarray(end)),"nonzero bytes after TAR string terminator");
  tarLayout(value.every(b=>b>=32&&b<=126),"non-ASCII TAR field");
  return String.fromCharCode(...value);
}
function tarOctal(field,emptyOK=false){
  if(emptyOK&&zeros(field))return 0;
  const str=String.fromCharCode(...field);
  const match=/^ *([0-7]+)[\0 ]*$/.exec(str);
  tarLayout(match!==null,"invalid TAR numeric field");
  const value=Number.parseInt(match[1],8);
  tarLayout(Number.isSafeInteger(value)&&value>=0,"TAR numeric range");
  return value;
}
function tarHeader(h){
  tarLayout(h.byteLength===TAR_BLOCK,"short TAR header");
  const checksum=tarOctal(h.subarray(148,156));
  let sum=0;
  for(let i=0;i<h.length;i++)sum+=i>=148&&i<156?32:h[i];
  tarLayout(sum===checksum,"TAR header checksum");
  // A restricted POSIX USTAR profile. No PAX/GNU extensions or ambiguous
  // alternative name encodings; G3 must emit this same profile.
  tarLayout(equal([...h.subarray(257,265)],[117,115,116,97,114,0,48,48]),"USTAR magic/version");
  const type=h[156],directory=type===53;
  tarLayout(type===0||type===48||directory,"unsupported TAR member type");
  tarLayout(zeros(h.subarray(157,257))&&zeros(h.subarray(265,329))&&zeros(h.subarray(500,512)),"TAR special metadata");
  tarLayout(tarOctal(h.subarray(100,108))<=0o777,"TAR special mode");
  tarLayout(tarOctal(h.subarray(108,116))===0&&tarOctal(h.subarray(116,124))===0&&
    tarOctal(h.subarray(136,148))===0&&tarOctal(h.subarray(329,337),true)===0&&
    tarOctal(h.subarray(337,345),true)===0,"TAR nonzero metadata");
  const name=tarText(h.subarray(0,100)),prefix=tarText(h.subarray(345,500));
  tarLayout(name.length>0,"empty TAR name");
  let path=prefix?prefix+"/"+name:name;
  // Only the standard optional single directory marker is recognized.
  // Never clean, URL-decode, case-fold or otherwise rewrite file paths.
  if(directory&&path.endsWith("/"))path=path.slice(0,-1);
  tarLayout(pathOK(path),"unsafe TAR path");
  const size=tarOctal(h.subarray(124,136));
  tarLayout(!directory||size===0,"nonempty TAR directory");
  return {path,size,directory};
}
function ancestorsOf(files){
  const dirs=new Set();
  for(const f of files){
    const parts=f.path.split("/");
    for(let i=1;i<parts.length;i++)dirs.add(parts.slice(0,i).join("/"));
  }
  return dirs;
}
function compressedStream(raw,signal){
  // One explicit producer owns the decoder writer. There is no custom
  // ReadableStream pull/enqueue or pipe cancellation race. Native decoder
  // allocation and actual peak memory still require G5 measurement.
  const decoder=new DecompressionStream("gzip");
  const writer=decoder.writable.getWriter();
  const reader=decoder.readable.getReader();
  let stopped=false;
  // Observe closed immediately, including native decoder errors that can
  // occur between writes.
  const writerClosed=writer.closed.then(()=>true,()=>false);
  const completion=(async()=>{
    try{
      for(let at=0;at<raw.byteLength&&!stopped&&!signal?.aborted;){
        const end=Math.min(at+GZIP_INPUT_BLOCK,raw.byteLength);
        await writer.write(raw.subarray(at,end));
        at=end;
      }
      if(stopped||signal?.aborted){
        try{await writer.abort()}catch{/* preserve the parser's error */}
        return false;
      }
      await writer.close();
      return await writerClosed;
    }catch{
      try{await writer.abort()}catch{/* preserve decoder failure */}
      return false;
    }finally{writer.releaseLock()}
  })();
  return {
    read:()=>reader.read(),
    async finish(success){
      try{
        if(!success){
          stopped=true;
          // Never cancel the native readable while a decoder write may
          // still emit bytes. Stop all new input; drain/discard only output
          // from bytes already submitted until the producer aborts/closes.
          // No discarded data is stored or exposed as verified payload.
          try{while(!(await reader.read()).done){}}catch{/* decoder error */}
        }
        const completed=await completion;
        if(success)tarLayout(completed,"incomplete gzip pipeline");
      }finally{reader.releaseLock()}
    }
  };
}
function boundedTarReader(reader,limit,signal){
  let pending=new Uint8Array(),at=0,received=0,consumed=0,ended=false;
  async function refill(){
    signal?.throwIfAborted();
    while(at===pending.byteLength&&!ended){
      let r;
      try{r=await reader.read()}catch{signal?.throwIfAborted();fail("ARCHIVE_LAYOUT","invalid or incomplete single gzip member")}
      signal?.throwIfAborted();
      if(r.done){ended=true;return false}
      tarLayout(r.value instanceof Uint8Array,"invalid decoded byte chunk");
      received+=r.value.byteLength;
      pending=r.value;at=0;
    }
    return at<pending.byteLength;
  }
  return {
    async exact(n,allowEOF=false){
      signal?.throwIfAborted();
      assert(Number.isSafeInteger(n)&&n>=0&&n<=Math.max(TAR_BLOCK,32*1024*1024),"EXPANDED_LIMIT","TAR read allocation");
      const out=new Uint8Array(n);
      let pos=0;
      while(pos<n){
        if(!await refill()){
          if(pos===0&&allowEOF)return null;
          fail("ARCHIVE_LAYOUT","truncated TAR member or terminator");
        }
        const count=Math.min(n-pos,pending.byteLength-at);
        // Count consumption, not platform-specific decompressor chunk sizes.
        assert(consumed+count<=limit,"EXPANDED_LIMIT","decoded TAR byte budget");
        consumed+=count;
        out.set(pending.subarray(at,at+count),pos);
        pos+=count;at+=count;
      }
      return out;
    },
    get received(){return received}
  };
}

/**
 * Check a registry-bound artifact from a complete array of indexed byte
 * chunks. Caller owns retrieval, deadline and same-origin restrictions.
 * Optional AbortSignal stops verification at cooperative observation points;
 * the returned promise settles only after decoder reader/writer shutdown.
 * Snapshot bytes before awaiting hashes; never return an
 * unverified archive or allow a caller to mutate verified file storage.
 */
export async function verifyArtifact(candidate,chunks,{signal}={}){
  signal?.throwIfAborted();
  assert(candidate&&boundCandidates.has(candidate),"MANIFEST_DIGEST","unbound Manifest");
  const m=candidate.manifest,artifact=m.artifact,files=indexesOf(candidate).files;
  assert(Array.isArray(chunks),"ARTIFACT_UNAVAILABLE","chunk collection");
  assert(chunks.length<=artifact.chunks.length,"ARTIFACT_SIZE","unexpected chunk count");
  const supplied=new Map();
  for(const entry of chunks){
    assert(exactKeys(entry,["index","data"])&&Number.isSafeInteger(entry.index)&&entry.index>=0&&entry.index<artifact.chunks.length,
      "ARTIFACT_SIZE","unexpected chunk descriptor");
    assert(!supplied.has(entry.index),"ARTIFACT_SIZE","duplicate chunk index");
    assert(entry.data instanceof Uint8Array,"ARTIFACT_UNAVAILABLE","missing chunk bytes");
    assert(entry.data.byteLength===artifact.chunks[entry.index].bytes,"ARTIFACT_SIZE","chunk length "+entry.index);
    supplied.set(entry.index,entry.data);
  }
  assert(supplied.size===artifact.chunks.length,"ARTIFACT_UNAVAILABLE","missing chunk");
  const raw=new Uint8Array(artifact.bytes);
  let pos=0;
  for(const desc of artifact.chunks){
    raw.set(supplied.get(desc.index),pos);pos+=desc.bytes;
  }
  assert(pos===artifact.bytes,"ARTIFACT_SIZE","bundle length");
  pos=0;
  for(const desc of artifact.chunks){
    const digest=await sha256(raw.subarray(pos,pos+desc.bytes));
    signal?.throwIfAborted();
    assert(digest===desc.sha256,"ARTIFACT_DIGEST","chunk "+desc.index);
    pos+=desc.bytes;
  }
  const digest=await sha256(raw);
  signal?.throwIfAborted();
  assert(digest===artifact.sha256,"ARTIFACT_DIGEST","bundle");
  // The deterministic G3 input profile uses an ordinary gzip header without
  // extra metadata and mtime=0; native gzip validates CRC, ISIZE and stream
  // termination. Single-member/trailing-byte behavior is replayed in locked
  // Node and Chromium by the same fixed corpus.
  tarLayout(raw.byteLength>=18&&raw[0]===31&&raw[1]===139&&raw[2]===8&&raw[3]===0&&zeros(raw.subarray(4,8)),"gzip header");
  const directories=ancestorsOf(m.files);
  // Expanded_bytes limits actual file payload. TAR headers, file padding,
  // possible ancestor entries and at most one record of end padding have a
  // separately derived ceiling (no new adjustable resource budget).
  const tarLimit=m.limits.expanded_bytes+m.files.length*(TAR_BLOCK*2-1)+directories.size*TAR_BLOCK+TAR_END_BLOCKS*TAR_BLOCK;
  const reader=compressedStream(raw,signal),input=boundedTarReader(reader,tarLimit,signal);
  const seen=new Set(),payloads=new Map(),bad=new Map();
  let expanded=0,success=false;
  try{
    for(;;){
      const h=await input.exact(TAR_BLOCK);
      if(zeros(h)){
        let count=1;
        for(;;){
          const block=await input.exact(TAR_BLOCK,true);
          if(block===null)break;
          tarLayout(zeros(block),"trailing TAR member/data");
          tarLayout(++count<=TAR_END_BLOCKS,"excess TAR end padding");
        }
        tarLayout(count>=2,"missing second TAR end block");
        break;
      }
      const {path,size,directory}=tarHeader(h);
      tarLayout(!seen.has(path),"duplicate TAR member: "+path);
      seen.add(path);
      if(directory){tarLayout(directories.has(path),"undeclared TAR directory: "+path);continue}
      const file=files.get(path);
      tarLayout(Boolean(file),"undeclared TAR file: "+path);
      expanded+=size;
      assert(expanded<=m.limits.expanded_bytes,"EXPANDED_LIMIT","file payload budget");
      // Reject wrong lengths before allocating memory for the untrusted size.
      // To preserve file/dependency classification, the role is fixed by the
      // authenticated Manifest, never by a TAR member's mode or extension.
      const code=file.role==="archive"?"ARCHIVE_DIGEST":"FILE_DIGEST";
      assert(size===file.bytes,code,"member size "+path);
      const payload=await input.exact(size);
      const pad=await input.exact((TAR_BLOCK-size%TAR_BLOCK)%TAR_BLOCK);
      tarLayout(zeros(pad),"nonzero TAR member padding");
      const digest=await sha256(payload);
      signal?.throwIfAborted();
      if(digest!==file.sha256)bad.set(path,code);
      payloads.set(path,payload);
    }
    // Only after EOF/CRC/ISIZE and layout checks: exact membership and
    // digests in canonical path order. Do not release partially verified data.
    for(const f of m.files){
      assert(payloads.has(f.path),f.role==="archive"?"ARCHIVE_MISSING":"FILE_MISSING",f.path);
      if(bad.has(f.path))fail(bad.get(f.path),f.path);
    }
    await verifyRecipes(candidate);
    signal?.throwIfAborted();
    const baseModuleSha256=await moduleDigest(candidate);
    signal?.throwIfAborted();
    const result=Object.freeze({
      manifestSha256:candidate.manifestSha256,
      artifactSha256:artifact.sha256,baseModuleSha256,
      expandedBytes:expanded,tarBytes:input.received,
      files:m.files,order:candidate.order,
      readFile(path){
        assert(payloads.has(path),"FILE_MISSING",path);
        return payloads.get(path).slice();
      }
    });
    success=true;
    return result;
  }finally{
    if(!success)payloads.clear();
    try{await reader.finish(success)}
    finally{
      // Abort during native close also must not expose the result.
      if(signal?.aborted){payloads.clear();signal.throwIfAborted()}
    }
  }
}
