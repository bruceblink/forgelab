// Test-only fixtures derived from a reference dist. Never publish these generations.
import {cp,readFile,writeFile,readdir,mkdir} from "node:fs/promises";
import {resolve} from "node:path";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import assert from "node:assert/strict";
const [source,out]=process.argv.slice(2);assert(source&&out,"usage: node scripts/tests/prepare-offline-fixtures.mjs DIST NEW_DIRECTORY");
const base=resolve(out);await mkdir(base);
for(const version of ["v1","v2","v3"]){
  const input=resolve(base,"source-"+version),dest=resolve(base,version);
  await cp(resolve(source),input,{recursive:true,errorOnExist:true});
  const html=await readFile(resolve(input,"index.html"),"utf8");
  assert(html.includes("</head>"));
  await writeFile(resolve(input,"index.html"),html.replace("</head>",'<meta name="forgelab-f3-test-tag" content="'+version+'"></head>'));
  // Same URL but different real Worker bytes; append a marker only to actual
  // Guest result messages. The acceptance code, compiler and kernel are unchanged.
  const assets=resolve(input,"assets"),guests=(await readdir(assets)).filter(n=>/^guest-.*\.js$/.test(n));assert.equal(guests.length,1);
  const guest=resolve(assets,guests[0]),code=await readFile(guest,"utf8");
  const marker=JSON.stringify("\nF3_WORKER_VERSION="+version+"\n");
  await writeFile(guest,'{const send=self.postMessage.bind(self);self.postMessage=(m,...args)=>{if(m?.kind==="result"&&typeof m.result?.output==="string")m.result.output+='+marker+';return send(m,...args);};}\n'+code);
  const audit=execFileSync(process.execPath,[fileURLToPath(new URL("../prepare-offline-site.mjs",import.meta.url)),input,dest],{encoding:"utf8",maxBuffer:4*1024*1024});
  await writeFile(resolve(base,"inventory-"+version+".json"),audit);
}
