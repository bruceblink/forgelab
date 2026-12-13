// Verify an isolated v2 reference static build. No network or publication.
import {createHash} from "node:crypto";
import {readFile,readdir,lstat} from "node:fs/promises";
import {resolve,relative,sep} from "node:path";
import assert from "node:assert/strict";
import {verifyRunnerAssetSet} from "./verify-runner-assets.mjs";
import entries from "../web/src/runtime/catalog.generated.mjs";
import {pathToFileURL} from "node:url";

const cap=25*1024*1024;
const lock=JSON.parse(await readFile(new URL("../runner/platform-environment.lock.json",import.meta.url)));
const sdk=JSON.parse(await readFile(new URL("../docs/audits/source-provenance-unkernel-v0.3.0-261129-61519ce-20261201.json",import.meta.url))).unkernel.vendor_files;
export async function verifyStaticSite(directory,catalog=entries){
  const root=resolve(directory),files=[];
  async function walk(dir){
    for(const name of (await readdir(dir)).sort()){
      const path=resolve(dir,name),st=await lstat(path);
      assert(!st.isSymbolicLink(),"symlinks are not deployment assets");
      if(st.isDirectory())await walk(path);
      else{
        assert(st.isFile()&&st.size<=cap,"invalid or oversized asset: "+path);
        const bytes=await readFile(path);assert.equal(bytes.length,st.size,"static asset changed");
        files.push({path:relative(root,path).split(sep).join("/"),size:st.size,sha256:createHash("sha256").update(bytes).digest("hex")});
      }
    }
  }
  assert((await lstat(root)).isDirectory(),"invalid static root");
  await walk(root);
  const names=new Map(files.map(f=>[f.path,f]));
  for(const p of ["index.html","_headers","opensource.txt","THIRD-PARTY-BROWSER.md"])
    assert(names.has(p),"missing "+p);
  const openSource=await readFile(resolve(root,"opensource.txt"),"utf8");
  assert(openSource.includes("66c799227429ca9b52a291413614dd8b79a61bf1")
    &&openSource.includes("7196d7fdfe513368f12ff87266100bc4945d2f73")
    &&openSource.includes("/runner-notices/SQLDB-LICENSE"),"missing database source/license provenance");
  assert(!files.some(f=>/^(api\/|runner\/|tests\/|node_modules\/|runtime-assets\/|go-lab\/)|\.test$|\.tgz$/.test(f.path)),"legacy or non-product files present");
  assert(!files.some(f=>/(?:^|\/)(?:source-candidate\.index\.json|source-part-\d{5}\.bin)$/.test(f.path)),"source candidate must stay outside runtime distribution");
  const worker=files.filter(f=>/^assets\/worker-v2-[A-Za-z0-9_-]+\.js$/.test(f.path));
  assert.equal(worker.length,1,"one v2 Worker required");
  assert(!files.some(f=>/^assets\/(?:guest|compiler|host)-.*\.js$/.test(f.path)),"legacy runtime worker present");
  const sdkPaths=files.filter(f=>f.path.startsWith("vendor/unkernel/")).map(f=>f.path.slice("vendor/unkernel/".length)).sort();
  assert.deepEqual(sdkPaths,Object.keys(sdk).sort(),"unexpected SDK file set");
  for(const [p,d] of Object.entries(sdk)){
    const f=names.get("vendor/unkernel/"+p);
    assert(f&&f.size===d.bytes&&f.sha256===d.sha256,"SDK digest mismatch: "+p);
  }
  const notices={
    "GO-LICENSE":"911f8f5782931320f5b8d1160a76365b83aea6447ee6c04fa6d5591467db9dad",
    "GO-PATENTS":"96f408bfae65bf137fc2525d3ecb030271c50c1e90799f87abf8846d8dd505cc",
    "SYNC-LICENSE":"2d36597f7117c38b006835ae7f537487207d8ec407aa9d9980794b2030cbc067",
    "SYNC-PATENTS":"96f408bfae65bf137fc2525d3ecb030271c50c1e90799f87abf8846d8dd505cc",
    "SQLDB-LICENSE":"50439e24a761ce1d304c627bb9f17a1658b07f0f156ba3f8aeca67811fc933c7"
  };
  assert.deepEqual(files.filter(f=>f.path.startsWith("runner-notices/")).map(f=>f.path.slice("runner-notices/".length)).sort(),
    Object.keys(notices).sort(),"unexpected Go notice set");
  for(const [name,sha] of Object.entries(notices))
    assert.equal(names.get("runner-notices/"+name)?.sha256,sha,"Go notice digest mismatch: "+name);
  const runners=await verifyRunnerAssetSet(root,catalog);
  for(const runner of runners){
    assert.equal(runner.contract_version,lock.runtime.contract_version);
    assert.equal(runner.unkernel.release,lock.runtime.unkernel_release);
    assert.equal(runner.unkernel.distribution_sha256,lock.runtime.unkernel_distribution_sha256);
    assert.equal(runner.unkernel.kernel_sha256,lock.runtime.kernel_sha256);
    assert.equal(names.get("vendor/unkernel/unkernel.wasm").sha256,lock.runtime.kernel_sha256);
    assert.equal(runner.toolchain.version,lock.runtime.go_version);
    assert.equal(runner.toolchain.distribution_sha256,lock.runtime.go_distribution_sha256);
    assert.equal(runner.toolchain.target,lock.runtime.target);
    assert.equal(runner.toolchain.goarm64,lock.runtime.goarm64);
    assert.equal(runner.toolchain.cgo_enabled,lock.runtime.cgo_enabled);
  }
  const headers=await readFile(resolve(root,"_headers"),"utf8");
  assert.match(headers,/Cross-Origin-Opener-Policy: same-origin/);
  assert.match(headers,/Cross-Origin-Embedder-Policy: require-corp/);
  assert.match(headers,/Content-Type: application\/wasm/);
  return {format:3,release:lock.runtime.unkernel_release,build_mode:"reference",
    runners,worker:worker[0].path,file_count:files.length,total_bytes:files.reduce((sum,f)=>sum+f.size,0),files};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)
  console.log(JSON.stringify(await verifyStaticSite(process.argv[2]??"web/dist"),null,2));
