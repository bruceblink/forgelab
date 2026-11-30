import {test} from "node:test";
import assert from "node:assert/strict";
import {cp,mkdir,mkdtemp,readFile,writeFile,rm} from "node:fs/promises";
import {spawnSync} from "node:child_process";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {fileURLToPath} from "node:url";

test("browser notices cover direct and transitive locked packages deterministically; missing notice fails",async t=>{
  const tmp=await mkdtemp(join(tmpdir(),"forgelab-browser-notices-"));
  t.after(()=>rm(tmp,{recursive:true,force:true}));
  await mkdir(join(tmp,"scripts"));
  await cp(fileURLToPath(new URL("../collect-browser-notices.mjs",import.meta.url)),join(tmp,"scripts/collect-browser-notices.mjs"));
  const web=join(tmp,"web"),dist=join(web,"dist"),modules=join(web,"node_modules");
  await mkdir(dist,{recursive:true});
  await writeFile(join(web,"package.json"),JSON.stringify({dependencies:{alpha:"1.0.0"}}));
  async function pkg(name,version,dependencies={},withLicense=true){
    const p=join(modules,name);await mkdir(p,{recursive:true});
    await writeFile(join(p,"package.json"),JSON.stringify({name,version,license:"MIT",dependencies}));
    if(withLicense)await writeFile(join(p,"LICENSE"),"test notice "+name+"\n");
  }
  await pkg("alpha","1.0.0",{beta:"2.0.0"});
  await pkg("beta","2.0.0",{alpha:"1.0.0"});
  await pkg("vite","8.4.0");
  const run=()=>spawnSync(process.execPath,[join(tmp,"scripts/collect-browser-notices.mjs")],{encoding:"utf8"});
  const a=run();assert.equal(a.status,0,a.stderr);
  const path=join(dist,"THIRD-PARTY-BROWSER.md"),first=await readFile(path,"utf8");
  for(const n of ["alpha","beta","vite"])assert(first.includes("test notice "+n));
  assert.equal(run().status,0);assert.equal(await readFile(path,"utf8"),first);
  await rm(join(modules,"beta/LICENSE"));
  const bad=run();assert.notEqual(bad.status,0);assert.match(bad.stderr,/no license notice found: beta@2\.0\.0/);
});
