// Format 3 offline release inventory, still using Runner Contract v2.
// No old-generation fallback, download, registration or deployment.
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {readFile,lstat,readdir} from "node:fs/promises";
import {resolve,join} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import assert from "node:assert/strict";
import {verifyRunnerAssetSet} from "./verify-runner-assets.mjs";
import entries from "../web/src/runtime/catalog.generated.mjs";

export const MANIFEST="offline-manifest.json", WORKER="offline-sw.js";
export const MAX_FILE=25*1024*1024, MAX_TOTAL=256*1024*1024, MAX_MANIFEST=256*1024;
export const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
const hex=/^[a-f0-9]{64}$/;
const reserved=new Set(["_headers",MANIFEST,WORKER]);
const required=["index.html","vendor/unkernel/web.mjs","vendor/unkernel/unkernel.wasm","THIRD-PARTY-BROWSER.md"];
const pathOK=p=>typeof p==="string"&&p.split("/").every(s=>/^[A-Za-z0-9_.-]+$/.test(s)&&s!=="."&&s!=="..");
export function inventory(root){
  return JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL("./verify-static-site.mjs",import.meta.url)),root],{encoding:"utf8",maxBuffer:4*1024*1024}));
}
// An explicit catalog is trusted build-time wiring only (e.g. private tests).
// The normal packaging CLI always uses the compiled product catalog.
export async function makeManifest(root,inv=inventory(root),workerTemplateSha256=null,catalog=entries){
  assert.equal(inv.format,3);assert.equal(inv.build_mode,"reference");
  assert(!Object.hasOwn(inv,"runner"),"legacy single-runner inventory");
  assert(Array.isArray(inv.files)&&inv.files.length===inv.file_count&&inv.files.length<=4096);
  const all=new Map();let total=0;
  for(const f of inv.files){
    assert(pathOK(f.path)&&!all.has(f.path),"invalid or duplicate asset path");
    assert(!/^(runtime-assets\/|go-lab\/)|\.test$/.test(f.path),"legacy runtime asset");
    assert(Number.isSafeInteger(f.size)&&f.size>=0&&f.size<=MAX_FILE&&hex.test(f.sha256),"invalid asset metadata");
    all.set(f.path,{path:f.path,size:f.size,sha256:f.sha256});total+=f.size;
  }
  assert.equal(total,inv.total_bytes);assert(total<=MAX_TOTAL,"asset budget exceeded");
  for(const p of [...required,inv.worker])assert(all.has(p),"missing offline asset: "+p);
  assert(/^assets\/worker-v2-[A-Za-z0-9_-]+\.js$/.test(inv.worker),"invalid v2 Worker");
  // Inventory passed by a caller is not authority. Match the complete
  // physical tree, reject links and verify all raw bytes again.
  const seen=new Set();
  async function walk(dir,prefix=""){
    for(const name of await readdir(dir)){
      const p=prefix+name,st=await lstat(join(dir,name));
      assert(!st.isSymbolicLink(),"static symlink");
      if(st.isDirectory())await walk(join(dir,name),p+"/");
      else{
        const f=all.get(p);
        assert(st.isFile()&&f&&st.size===f.size,"physical inventory mismatch: "+p);
        assert.equal(digest(await readFile(join(dir,name))),f.sha256,"asset digest mismatch: "+p);
        seen.add(p);
      }
    }
  }
  await walk(resolve(root));assert.equal(seen.size,all.size,"incomplete physical inventory");
  const runners=await verifyRunnerAssetSet(root,catalog);
  assert.deepEqual(inv.runners,runners,"runner identity set differs from verified bytes");
  for(const runner of runners){
    assert.equal(inv.release,runner.unkernel.release);
    const base="runner-v2/"+runner.manifest_sha256+"/";
    assert.equal(all.get(base+"manifest.json")?.sha256,runner.manifest_sha256);
    for(const chunk of runner.chunks){
      const f=all.get(chunk.path);
      assert(f&&f.size===chunk.bytes&&f.sha256===chunk.sha256,"runner chunk mismatch: "+chunk.path);
    }
    if(runner.editor!==null)for(const name of ["starter","solution"]){
      const f=all.get(base+name+".go.txt"),d=runner.editor[name];
      assert(f&&f.size===d.bytes&&f.sha256===d.sha256,"editor identity mismatch: "+name);
    }
    assert.equal(all.get("vendor/unkernel/unkernel.wasm").sha256,runner.unkernel.kernel_sha256);
    // Every experiment shares the same frozen runtime distribution; only
    // module-specific language level may differ.
    const {language,...toolchain}=runner.toolchain;
    const {language:_,...firstToolchain}=runners[0].toolchain;
    assert.deepEqual(toolchain,firstToolchain,"mixed toolchain identity");
    assert.deepEqual(runner.unkernel,runners[0].unkernel,"mixed Unkernel identity");
  }
  assert(workerTemplateSha256===null||hex.test(workerTemplateSha256),"invalid worker template digest");
  const files=[...all.values()].filter(f=>!reserved.has(f.path)).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  const manifest={format:3,contract_version:2,release:inv.release,build_mode:inv.build_mode,
    runners,worker:inv.worker,worker_template_sha256:workerTemplateSha256,files};
  const bytes=Buffer.from(JSON.stringify(manifest)+"\n");assert(bytes.length<=MAX_MANIFEST,"manifest too large");
  return {manifest,bytes,id:digest(bytes)};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const root=resolve(process.argv[2]??"web/dist");
  process.stdout.write((await makeManifest(root)).bytes);
}
