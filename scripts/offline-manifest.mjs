// Build-time only. Reuse the existing static verifier, never download resources.
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {readFile} from "node:fs/promises";
import {resolve} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import assert from "node:assert/strict";

export const MANIFEST="offline-manifest.json", WORKER="offline-sw.js";
export const MAX_FILE=25*1024*1024, MAX_TOTAL=256*1024*1024, MAX_MANIFEST=256*1024;
export const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
const hex=/^[a-f0-9]{64}$/;
const reserved=new Set(["_headers",MANIFEST,WORKER]);
const required=["index.html","runtime-assets/manifest.json","runtime-assets/fixture.test","vendor/unkernel/web.mjs","vendor/unkernel/unkernel.wasm","go-lab/manifest.json","go-lab/starter.go.txt","go-lab/solution.go.txt"];
const pathOK=p=>typeof p==="string"&&p.split("/").every(s=>/^[A-Za-z0-9_.-]+$/.test(s)&&s!=="."&&s!=="..");
export function inventory(root){
  return JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL("./verify-static-site.mjs",import.meta.url)),root],{encoding:"utf8",maxBuffer:4*1024*1024}));
}
export async function makeManifest(root,inv=inventory(root),workerTemplateSha256=null){
  assert.equal(inv.format,1);assert.equal(inv.release,"v0.3.0-261129-61519ce");assert.equal(inv.build_mode,"reference");
  assert(Array.isArray(inv.files)&&inv.files.length===inv.file_count&&inv.files.length<=4096);
  const all=new Map();let total=0;
  for(const f of inv.files){
    assert(pathOK(f.path)&&!all.has(f.path),"invalid or duplicate asset path");
    assert(Number.isSafeInteger(f.size)&&f.size>=0&&f.size<=MAX_FILE&&hex.test(f.sha256),"invalid asset metadata");
    all.set(f.path,{path:f.path,size:f.size,sha256:f.sha256});total+=f.size;
  }
  assert.equal(total,inv.total_bytes);assert(total<=MAX_TOTAL,"asset budget exceeded");
  for(const p of required)assert(all.has(p),"missing offline asset: "+p);
  const data=await readFile(resolve(root,"go-lab/manifest.json"));
  assert.equal(digest(data),all.get("go-lab/manifest.json").sha256);
  assert(data.length<=8192,"compiler manifest too large");
  const m=JSON.parse(data);
  assert(m.format===1&&m.experiment==="go-errgroup-cancellation"&&m.revision==="v1"&&m.go==="go1.27.4"&&m.arch==="linux/arm64"&&hex.test(m.sha256),"invalid Go manifest");
  assert(Array.isArray(m.chunks)&&m.chunks.length>=1&&m.chunks.length<=12);
  const pack=createHash("sha256");let size=0;
  for(const [i,c] of m.chunks.entries()){
    assert.equal(c.name,"part-"+String(i).padStart(2,"0")+".bin");
    assert(Number.isSafeInteger(c.bytes)&&c.bytes>0&&c.bytes<=8*1024*1024&&hex.test(c.sha256));
    const p="go-lab/"+c.name,f=all.get(p);
    assert(f&&f.size===c.bytes&&f.sha256===c.sha256,"compiler chunk mismatch: "+p);
    const bytes=await readFile(resolve(root,p));
    assert.equal(bytes.length,c.bytes);assert.equal(digest(bytes),c.sha256);
    pack.update(bytes);size+=bytes.length;
  }
  assert(size>0&&size<=96*1024*1024&&size===m.bytes&&pack.digest("hex")===m.sha256,"compiler pack mismatch");
  assert.equal([...all.keys()].filter(p=>/^go-lab\/part-.*\.bin$/.test(p)).length,m.chunks.length,"unexpected compiler chunks");
  assert(workerTemplateSha256===null||hex.test(workerTemplateSha256),"invalid worker template digest");
  const files=[...all.values()].filter(f=>!reserved.has(f.path)).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  const manifest={format:1,release:inv.release,build_mode:inv.build_mode,worker_template_sha256:workerTemplateSha256,files};
  const bytes=Buffer.from(JSON.stringify(manifest)+"\n");assert(bytes.length<=MAX_MANIFEST,"manifest too large");
  return {manifest,bytes,id:digest(bytes)};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const root=resolve(process.argv[2]??"web/dist");
  process.stdout.write((await makeManifest(root)).bytes);
}
