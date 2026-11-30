// Only the pre-existing allowlisted Pages preview branch produces an offline dist.
// No-op for main, ordinary CI, development, and other branches.
import {execFileSync} from "node:child_process";
import {mkdtemp,rename,rm,readFile} from "node:fs/promises";
import {resolve,join} from "node:path";
import {fileURLToPath} from "node:url";
import {digest,inventory} from "./offline-manifest.mjs";
import assert from "node:assert/strict";

if(process.env.CF_PAGES_BRANCH!=="preview/initial")process.exit(0);
assert.equal(process.env.CF_PAGES,"1","preview packaging is only for explicit Pages builds");
const web=fileURLToPath(new URL("../web/",import.meta.url));
const dist=resolve(web,"dist"), staging=await mkdtemp(join(web,".pages-preview-"));
const candidate=resolve(staging,"offline"), backup=resolve(staging,"reference");
let saved=false,swapped=false;
try{
  const audit=JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL("./prepare-offline-site.mjs",import.meta.url)),dist,candidate],{encoding:"utf8",maxBuffer:4*1024*1024}));
  const manifest=await readFile(resolve(candidate,"offline-manifest.json"));
  const id=digest(manifest);
  assert.equal(audit.files.find(f=>f.path==="offline-manifest.json")?.sha256,id);
  assert.deepEqual(inventory(candidate),audit);
  await rename(dist,backup);saved=true;
  await rename(candidate,dist);swapped=true;
  console.log("FORGELAB_OFFLINE_PREVIEW "+JSON.stringify({commit:process.env.CF_PAGES_COMMIT_SHA??null,id,files:audit.file_count,bytes:audit.total_bytes,manifest_sha256:id,worker_sha256:audit.files.find(f=>f.path==="offline-sw.js")?.sha256}));
}catch(error){
  if(saved&&!swapped)await rename(backup,dist);
  throw error;
}finally{
  // Keep the backup if rollback itself failed; never discard the only valid dist.
  if(!saved||swapped)await rm(staging,{recursive:true,force:true});
}
