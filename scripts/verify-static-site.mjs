// Verify a reference-only static build. No network or cloud credentials.
import { createHash } from "node:crypto";
import { readFile, readdir, lstat } from "node:fs/promises";
import { resolve, relative, sep } from "node:path";
import assert from "node:assert/strict";
const root = resolve(process.argv[2] ?? "web/dist");
const cap = 25*1024*1024;
const pinnedKernel = "041e9575851adc93bd7f3b99a7e5fb00cc94db88326bff521371262de22270e9";
const release = "v0.3.0-261129-61519ce";
const files = [];
async function walk(dir) {
  for (const name of (await readdir(dir)).sort()) {
    const path = resolve(dir,name);
    const st = await lstat(path);
    assert(!st.isSymbolicLink(),"symlinks are not deployment assets");
    if(st.isDirectory()) await walk(path);
    else {
      assert(st.isFile() && st.size<=cap,"invalid or oversized asset: "+path);
      files.push({path:relative(root,path).split(sep).join("/"),size:st.size});
    }
  }
}
await walk(root);
const names = new Set(files.map(f=>f.path));
for (const f of ["index.html","_headers","opensource.txt","runtime-assets/manifest.json","runtime-assets/fixture.test","vendor/unkernel/web.mjs","vendor/unkernel/unkernel.wasm","vendor/unkernel/LICENSE","vendor/unkernel/LICENSE-MIT","vendor/unkernel/THIRD-PARTY.md"]) assert(names.has(f),"missing "+f);
assert(!files.some(f=>/^(api\/|runner\/|tests\/|node_modules\/)|(?:^|\/)(busy|overflow)\.test$|\.tgz$/.test(f.path)),"non-production files present");
assert(!files.some(f=>/(?:^|\/)(?:source-candidate\.index\.json|source-part-\d{5}\.bin)$/.test(f.path)),"source candidate must stay outside runtime distribution");
const manifest=JSON.parse(await readFile(resolve(root,"runtime-assets/manifest.json"),"utf8"));
assert.equal(manifest.experiment,"go-errgroup-cancellation");
assert.equal(manifest.revision,"v1");
assert.equal(manifest.arch,"linux/arm64");
assert.equal(manifest.go,"go1.27.4");
assert.equal(manifest.unkernel,release);
assert.equal(manifest.kernel_sha256,pinnedKernel);
assert.equal(manifest.build_mode,"reference","refuse a negative-control deployment");
assert.match(manifest.artifact_sha256,/^[a-f0-9]{64}$/);
const sha=async name=>createHash("sha256").update(await readFile(resolve(root,name))).digest("hex");
assert.equal(await sha("vendor/unkernel/unkernel.wasm"),pinnedKernel);
assert.equal(await sha("runtime-assets/fixture.test"),manifest.artifact_sha256);
const headers=await readFile(resolve(root,"_headers"),"utf8");
assert.match(headers,/Cross-Origin-Opener-Policy: same-origin/);
assert.match(headers,/Cross-Origin-Embedder-Policy: require-corp/);
assert.match(headers,/Content-Type: application\/wasm/);
for(const f of files)f.sha256=await sha(f.path);
console.log(JSON.stringify({format:1,release,build_mode:"reference",file_count:files.length,total_bytes:files.reduce((sum,f)=>sum+f.size,0),files},null,2));
