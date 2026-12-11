/* Runner v2, offline format 3. One active worker owns exactly one verified release cache. */
const ID='__MANIFEST_SHA256__', PREFIX='forgelab-offline-v2-', NAME=PREFIX+ID;
const META='forgelab-offline-metadata-v2', MANIFEST='/offline-manifest.json', LEDGER='/__runner_v2_ledger__';
const MAX_FILE=25*1024*1024, MAX_TOTAL=256*1024*1024, MAX_MANIFEST=256*1024;
const origin=self.location.origin, url=p=>new URL(p,origin).href;
const hex=/^[a-f0-9]{64}$/;
const assert=(ok,msg)=>{if(!ok)throw Error(msg);};
const sha=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
async function bounded(response,max){
  assert(response && response.status===200 && response.body && !response.redirected,'invalid response');
  const r=response.body.getReader(), chunks=[];let len=0;
  try{for(;;){const {done,value}=await r.read();if(done)break;len+=value.byteLength;if(len>max){await r.cancel();throw Error('response exceeds bound');}chunks.push(value);}}
  finally{r.releaseLock();}
  const bytes=new Uint8Array(len);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length;}return bytes;
}
// Pages redirects /index.html to /. Fetch the canonical route, but keep the
// manifest/cache key /index.html and verify the exact bytes. No redirect is followed.
const fetchStatic=(p,signal)=>fetch(url(p==='/index.html'?'/':p),{cache:'no-store',credentials:'omit',redirect:'error',signal});
async function manifestFrom(response){
  const b=await bounded(response,MAX_MANIFEST);assert(await sha(b)===ID,'manifest digest mismatch');
  const m=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b));
  assert(m.format===3&&!Object.hasOwn(m,'runner')&&m.contract_version===2&&m.release==='v0.3.0-261129-61519ce'&&m.build_mode==='reference'&&hex.test(m.worker_template_sha256),'manifest schema');
  assert(Array.isArray(m.files)&&m.files.length>0&&m.files.length<=4096,'manifest count');
  let total=0;const map=new Map();
  for(const f of m.files){
    assert(typeof f.path==='string'&&f.path.split('/').every(s=>/^[A-Za-z0-9_.-]+$/.test(s)&&s!=='.'&&s!=='..'),'invalid path');
    const p='/'+f.path;assert(![MANIFEST,'/offline-sw.js','/_headers',LEDGER].includes(p)&&!map.has(p)&&!/^\/(runtime-assets|go-lab)\//.test(p)&&!p.endsWith('.test'),'reserved/duplicate/legacy path');
    assert(Number.isSafeInteger(f.size)&&f.size>=0&&f.size<=MAX_FILE&&hex.test(f.sha256),'invalid asset descriptor');
    total+=f.size;assert(total<=MAX_TOTAL,'manifest size cap');map.set(p,f);
  }
  assert(Array.isArray(m.runners)&&m.runners.length>0&&m.runners.length<=m.files.length,'runner identity set');
  assert(typeof m.worker==='string'&&/^assets\/worker-v2-[A-Za-z0-9_-]+\.js$/.test(m.worker),'worker identity');
  const identities=new Set(),digests=new Set(),namespace=new Set();
  const identity=s=>typeof s==='string'&&/^[\x20-\x7e]+$/.test(s);
  const pathOK=p=>typeof p==='string'&&p.length>0&&p.length<=512&&p.split('/').every(s=>/^[A-Za-z0-9._-]+$/.test(s)&&s!=='.'&&s!=='..'&&!s.endsWith('.'));
  const digestOK=s=>typeof s==='string'&&hex.test(s);
  for(const r of m.runners){
    assert(r?.contract_version===2&&identity(r.experiment)&&identity(r.revision)&&identity(r.module_path)&&
      digestOK(r.manifest_sha256)&&digestOK(r.artifact_sha256)&&digestOK(r.base_module_sha256),'runner identity');
    const logical=JSON.stringify([r.experiment,r.revision]);
    assert(!identities.has(logical)&&!digests.has(r.manifest_sha256),'duplicate runner identity');
    identities.add(logical);digests.add(r.manifest_sha256);
    assert(r.unkernel?.release===m.release&&digestOK(r.unkernel.distribution_sha256)&&digestOK(r.unkernel.kernel_sha256)&&
      r.toolchain?.version==='go1.27.4'&&r.toolchain.target==='linux/arm64'&&r.toolchain.goarm64==='v8.0'&&
      r.toolchain.cgo_enabled===false&&digestOK(r.toolchain.distribution_sha256),'runtime identity');
    assert(r.unkernel.kernel_sha256===m.runners[0].unkernel.kernel_sha256&&
      r.unkernel.distribution_sha256===m.runners[0].unkernel.distribution_sha256&&
      r.toolchain.distribution_sha256===m.runners[0].toolchain.distribution_sha256,'mixed runtime identity');
    const base='/runner-v2/'+r.manifest_sha256+'/';
    assert(map.get(base+'manifest.json')?.sha256===r.manifest_sha256,'Manifest binding');
    namespace.add(base+'manifest.json');
    assert(Array.isArray(r.chunks)&&r.chunks.length>0&&r.chunks.length<=12,'chunk collection');
    let compressed=0;
    for(const [i,c] of r.chunks.entries()){
      const p=base+'part-'+String(i).padStart(2,'0')+'.bin',f=map.get(p);
      assert('/'+c.path===p&&Number.isSafeInteger(c.bytes)&&c.bytes>0&&c.bytes<=8388608&&
        digestOK(c.sha256)&&f?.size===c.bytes&&f.sha256===c.sha256,'chunk binding');
      compressed+=c.bytes;namespace.add(p);
    }
    assert(compressed<=96*1024*1024,'compressed budget');
    if(r.editor!==null){
      assert(r.editor&&pathOK(r.editor.path)&&r.editor.path.startsWith('src/'),'editor binding');
      for(const name of ['starter','solution']){
        const e=r.editor[name],p=base+name+'.go.txt',f=map.get(p);
        assert(e&&Number.isSafeInteger(e.bytes)&&e.bytes>=0&&e.bytes<=65536&&digestOK(e.sha256)&&
          f?.size===e.bytes&&f.sha256===e.sha256,'editor digest binding');
        namespace.add(p);
      }
    }
  }
  assert([...map.keys()].filter(p=>p.startsWith('/runner-v2/')).length===namespace.size&&
    [...namespace].every(p=>map.has(p)),'mixed runner namespace');
  for(const p of ['/index.html','/offline-register.js','/vendor/unkernel/web.mjs','/vendor/unkernel/unkernel.wasm','/THIRD-PARTY-BROWSER.md','/'+m.worker])
    assert(map.has(p),'missing required '+p);
  assert(map.get('/vendor/unkernel/unkernel.wasm').sha256===m.runners[0].unkernel.kernel_sha256,'kernel identity');
  return {map,bytes:b};
}
async function verifyResponse(r,p,f){
  assert(r&&r.status===200&&!r.redirected,'asset unavailable '+p);
  if(p==='/index.html'||/\.(m?js)$/.test(p)){
    assert(r.headers.get('cross-origin-opener-policy')==='same-origin','COOP '+p);
    assert(r.headers.get('cross-origin-embedder-policy')==='require-corp','COEP '+p);
  }
  if(p.endsWith('.wasm'))assert(r.headers.get('content-type')?.split(';')[0].trim()==='application/wasm','Wasm MIME '+p);
  if(/\.(m?js)$/.test(p))assert(/^(text|application)\/(java|ecma)script(?:;|$)/i.test(r.headers.get('content-type')??''),'JS MIME '+p);
  if(p==='/index.html')assert(/^text\/html(?:;|$)/i.test(r.headers.get('content-type')??''),'HTML MIME');
  const b=await bounded(r,f.size);assert(b.length===f.size&&await sha(b)===f.sha256,'asset digest mismatch '+p);return b;
}
// Cache and serve precisely the already verified decoded bytes. Keeping the
// network Response's tee branch can fail at Cache.put on large WASM assets.
// Retain security and MIME headers; normalize representation-only headers.
function verifiedResponse(r,bytes){
  const headers=new Headers(r.headers);
  for(const name of ['content-encoding','content-length','transfer-encoding','connection','content-range','set-cookie'])headers.delete(name);
  headers.set('Content-Length',String(bytes.byteLength));
  return new Response(bytes,{status:200,headers});
}
const nameOK=n=>n===null||(typeof n==='string'&&n.startsWith(PREFIX)&&hex.test(n.slice(PREFIX.length)));
async function readLedger(){
  const r=await (await caches.open(META)).match(url(LEDGER));
  if(!r)return {active:null,previous:null};
  const data=await r.json();assert(nameOK(data.active)&&nameOK(data.previous),'invalid cache ledger');return data;
}
const lock=fn=>navigator.locks.request('forgelab-offline-cache-v2',fn);
async function verifyCached(c,m){for(const [p,f] of m.map)await verifyResponse(await c.match(url(p)),p,f);}
async function install(){
  // A cache with the manifest marker is immutable. Reuse only after full verification.
  // An unmarked cache may be residue from a killed install, never a valid release.
  const ledger=await readLedger();
  if(await caches.has(NAME)){
    const existing=await caches.open(NAME), mark=await existing.match(url(MANIFEST));
    if(mark){await verifyCached(existing,await manifestFrom(mark));return;}
    assert(ledger.active!==NAME&&ledger.previous!==NAME,'protected cache incomplete');await caches.delete(NAME);
  }
  const abort=new AbortController(), timer=setTimeout(()=>abort.abort(),150000);
  try{
    const manifest=await manifestFrom(await fetchStatic(MANIFEST,abort.signal));
    const c=await caches.open(NAME);
    for(const [p,f] of manifest.map){const r=await fetchStatic(p,abort.signal);const bytes=await verifyResponse(r,p,f);await c.put(url(p),verifiedResponse(r,bytes));}

    // Marker is last: no incomplete generation may be activated.
    await c.put(url(MANIFEST),new Response(manifest.bytes,{headers:{'Content-Type':'application/json'}}));
  }catch(e){await caches.delete(NAME);throw e;}finally{clearTimeout(timer);}
}
self.addEventListener('install',e=>e.waitUntil(lock(install)));
self.addEventListener('activate',e=>e.waitUntil(lock(async()=>{
  // Browser activation is the commit point. Ledger is for conservative garbage collection only.
  // Failure to record/clean must not cause another generation to be served.
  try{
    const old=await readLedger();
    const previous=old.active===NAME?old.previous:old.active;
    const retired=old.previous!==NAME&&old.previous!==previous?old.previous:null;
    const meta=await caches.open(META);
    await meta.put(url(LEDGER),new Response(JSON.stringify({active:NAME,previous}),{headers:{'Content-Type':'application/json'}}));
    // Only known retired generations, never arbitrary candidate or unrelated caches.
    if(retired&&!self.registration.installing&&!self.registration.waiting)await caches.delete(retired);
    // Remove orphan *incomplete* staging caches under the same cross-worker lock.
    for(const n of await caches.keys())if(n.startsWith(PREFIX)&&n!==NAME&&n!==previous){const c=await caches.open(n);if(!await c.match(url(MANIFEST)))await caches.delete(n);}
  }catch(e){console.warn('Runner v2 conservative GC deferred',e);}
})));
let mapPromise;
async function getRelease(){
  assert(await caches.has(NAME),'version cache missing');
  const c=await caches.open(NAME), marker=await c.match(url(MANIFEST));
  assert(marker,'version cache incomplete');
  const {map}=await (mapPromise??=manifestFrom(marker));
  return {c,map};
}
self.addEventListener('message',e=>{
  if(e.data?.type!=='forgelab-offline-status'||!e.ports[0])return;
  e.waitUntil((async()=>{
    try{const {c}=await getRelease();
      // Revalidate marker and every asset before advertising readiness.
      const manifest=await manifestFrom(await c.match(url(MANIFEST)));
      await verifyCached(c,manifest);
      e.ports[0].postMessage({ready:true,id:ID,contract_version:2});
    }catch{e.ports[0].postMessage({ready:false,id:ID,contract_version:2});}
  })());
});
async function serve(req){
  const u=new URL(req.url);
  const {c,map}=await getRelease();
  if(req.headers.has('range'))return new Response('Range not supported',{status:416});
  if(req.mode!=='navigate'&&u.search)return new Response('Unversioned query not supported',{status:404});
  const p=req.mode==='navigate'&&(u.pathname==='/'||u.pathname==='/index.html')?'/index.html':u.pathname;
  if(!map.has(p))return new Response('Not in this ForgeLab release',{status:404});
  const r=await c.match(url(p));
  // No network fallback, and no cross-generation lookup.
  if(!r)return new Response('ForgeLab asset missing',{status:503});
  const bytes=await verifyResponse(r,p,map.get(p));return verifiedResponse(r,bytes);
}
self.addEventListener('fetch',e=>{
  const r=e.request,u=new URL(r.url);
  if(r.method==='GET'&&u.origin===origin)e.respondWith(serve(r).catch(()=>new Response('ForgeLab cache unavailable',{status:503})));
});
