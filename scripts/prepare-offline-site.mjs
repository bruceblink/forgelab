// Explicit reference-only packaging; default Vite/Pages build is unchanged.
// A fresh sibling staging directory is renamed only after the final audit succeeds.
import {readFile,writeFile,cp,mkdtemp,rename,rm,lstat} from "node:fs/promises";
import {dirname,resolve,relative,sep} from "node:path";
import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
import {verifyStaticSite} from "./verify-static-site.mjs";
import entries from "../web/src/runtime/catalog.generated.mjs";
import {makeManifest,digest,MANIFEST,WORKER} from "./offline-manifest.mjs";

// Explicit catalog injection is only for trusted build-time callers/private
// verification. The normal CLI always uses the compiled catalog.
export async function prepareOfflineSite(input,output,catalog=entries){
  assert(input&&output,"usage: node scripts/prepare-offline-site.mjs INPUT_DIST NEW_OUTPUT_DIST > final-inventory.json");
  const source=resolve(input),dest=resolve(output);
  const within=(a,b)=>{const r=relative(a,b);return !r||(!r.startsWith(".."+sep)&&r!=="..");};
  assert(!within(source,dest)&&!within(dest,source),"input and output must be separate trees");
  try{await lstat(dest);throw Error("output already exists");}catch(e){if(e.code!=="ENOENT")throw e;}
  const original=await verifyStaticSite(source,catalog);
  await makeManifest(source,original,null,catalog);
  for(const f of original.files)assert(![MANIFEST,WORKER,"offline-register.js"].includes(f.path),"input already contains offline bootstrap");
  const template=await readFile(new URL("../web/offline/sw.js",import.meta.url),"utf8");
  const bootstrap=await readFile(new URL("../web/offline/register.js",import.meta.url));
  assert.equal(template.split("__MANIFEST_SHA256__").length,2,"worker must have exactly one manifest placeholder");
  const staging=await mkdtemp(resolve(dirname(dest),".forgelab-offline-"));
  try{
    await cp(source,staging,{recursive:true,errorOnExist:true});
    // Verify that the copied bytes still match the trusted reference inventory.
    assert.deepEqual(await verifyStaticSite(staging,catalog),original);
    const html=await readFile(resolve(staging,"index.html"),"utf8");
    const entries=[...html.matchAll(/<script\s+type="module"\s+crossorigin\s+src="(\/assets\/[A-Za-z0-9_.-]+\.js)"\s*><\/script>/g)];
    assert.equal(entries.length,1,"expected exactly one Vite entry");
    const entry=entries[0][1];
    assert(original.files.some(f=>"/"+f.path===entry),"entry not in inventory");
    const next=html.replace(entries[0][0],'<!-- Entry is started only by offline-register after controller verification. -->')
      .replace('<div id="app"></div>', '<div id="offline-status" role="status" aria-live="polite" style="padding:1rem">Preparing verified offline resources…</div><div id="app" data-offline-entry="'+entry+'"></div><script defer src="/offline-register.js"></script>');
    assert(next!==html&&next.includes('data-offline-entry="'+entry+'"')&&!/<script\s+type="module"/.test(next),"offline bootstrap gate not installed");
    await writeFile(resolve(staging,"index.html"),next);
    await writeFile(resolve(staging,"offline-register.js"),bootstrap);
    const {bytes,id}=await makeManifest(staging,await verifyStaticSite(staging,catalog),digest(template),catalog);
    await writeFile(resolve(staging,MANIFEST),bytes);
    await writeFile(resolve(staging,WORKER),template.replace("__MANIFEST_SHA256__",id));
    const final=await verifyStaticSite(staging,catalog);
    const reconstructed=await makeManifest(staging,final,digest(template),catalog);
    assert.equal(reconstructed.id,id,"final inventory does not match browser manifest");
    assert.equal(final.files.find(f=>f.path===MANIFEST)?.sha256,id);
    assert.equal(final.files.find(f=>f.path===WORKER)?.sha256,digest(template.replace("__MANIFEST_SHA256__",id)));
    await rename(staging,dest);
    return final;
  }catch(e){await rm(staging,{recursive:true,force:true});throw e;}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const [input,output]=process.argv.slice(2);
  console.log(JSON.stringify(await prepareOfflineSite(input,output),null,2));
}
