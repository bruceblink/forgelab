// Build-time only. Collect notices from the frozen installed browser dependency
// closure, including packages that may already be bundled inside a dependency.
// Vite is included for its generated client/modulepreload runtime.
import {readFile,readdir,realpath,writeFile,stat} from "node:fs/promises";
import {resolve,dirname,join,parse} from "node:path";
import {fileURLToPath} from "node:url";
import assert from "node:assert/strict";

const web=fileURLToPath(new URL("../web/",import.meta.url));
const dist=resolve(process.argv[2]??join(web,"dist"));
const out=join(dist,"THIRD-PARTY-BROWSER.md");
const project=JSON.parse(await readFile(join(web,"package.json"),"utf8"));
const roots=Object.keys(project.dependencies??{}).sort();
const validName=/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i;
const packageAt=async(from,name)=>{
  assert(validName.test(name),"invalid package name");
  for(let dir=from;;dir=dirname(dir)){
    const path=join(dir,"node_modules",name);
    try{
      const actual=await realpath(path);
      const meta=JSON.parse(await readFile(join(actual,"package.json"),"utf8"));
      assert.equal(meta.name,name,"dependency name mismatch");
      return {actual,meta};
    }catch(e){if(e.code!=="ENOENT"&&e.code!=="ENOTDIR")throw e;}
    if(dir===parse(dir).root)throw Error("missing installed dependency: "+name);
  }
};
const seen=new Set(), records=new Map();
async function collect(from,name,transitive=true){
  const {actual,meta}=await packageAt(from,name);
  if(seen.has(actual))return;
  seen.add(actual);
  assert(typeof meta.version==="string"&&meta.version.length>0&&typeof meta.license==="string","package metadata incomplete: "+name);
  const id=name+"@"+meta.version;
  const files=(await readdir(actual)).filter(n=>/^(licen[cs]e|copying|notice|patents)(?:[._-].*)?$/i.test(n)).sort();
  assert(files.length>0,"no license notice found: "+id);
  const notices=[];
  for(const n of files){
    const p=join(actual,n),s=await stat(p);
    assert(s.isFile()&&s.size>0&&s.size<=1024*1024,"invalid license notice: "+id+"/"+n);
    notices.push({name:n,content:await readFile(p,"utf8")});
  }
  const entry={name,version:meta.version,license:meta.license,notices};
  if(records.has(id))assert.deepEqual(records.get(id),entry,"same package version has different notices");
  else records.set(id,entry);
  if(transitive){
    // Include installed optional runtime dependencies; fail on missing required ones.
    for(const dep of Object.keys(meta.dependencies??{}).sort())await collect(actual,dep);
    for(const dep of Object.keys(meta.optionalDependencies??{}).sort()){
      let present=true;
      try{await packageAt(actual,dep);}catch(e){if(!String(e.message).startsWith("missing installed dependency:"))throw e;present=false;}
      if(present)await collect(actual,dep);
    }
  }
}
for(const name of roots)await collect(web,name);
await collect(web,"vite",false);
const items=[...records.values()].sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:a.version<b.version?-1:a.version>b.version?1:0);
let report="# ForgeLab browser dependency notices\n\nGenerated from the installed frozen dependency closure. This conservative list may include code eliminated by tree shaking; it is not a claim that every dependency is present in the final bundle or that all other distribution obligations are satisfied.\n\n";
for(const p of items){
  report+="## "+p.name+" "+p.version+" ("+p.license+")\n\n";
  for(const f of p.notices)report+="### "+f.name+"\n\n"+f.content.trimEnd()+"\n\n";
}
await writeFile(out,report);
console.log("FORGELAB_BROWSER_NOTICES "+JSON.stringify({packages:items.map(({name,version,license})=>({name,version,license})),file:"THIRD-PARTY-BROWSER.md"}));
