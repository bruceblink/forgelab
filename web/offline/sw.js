/* F3 offline release worker. One active worker owns exactly one verified cache. */
const ID='__MANIFEST_SHA256__', PREFIX='forgelab-f3-v1-', NAME=PREFIX+ID;
const META='forgelab-f3-metadata-v1', MANIFEST='/offline-manifest.json', LEDGER='/__f3_ledger__';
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
  const m=JSON.parse(new TextDecoder().decode(b));
  assert(m.format===1&&m.release==='v0.3.0-261129-61519ce'&&m.build_mode==='reference'&&hex.test(m.worker_template_sha256),'manifest schema');
  assert(Array.isArray(m.files)&&m.files.length>0&&m.files.length<=4096,'manifest count');
  let total=0;const map=new Map();
  for(const f of m.files){
    assert(typeof f.path==='string'&&f.path.split('/').every(s=>/^[A-Za-z0-9_.-]+$/.test(s)&&s!=='.'&&s!=='..'),'invalid path');
    const p='/'+f.path;assert(![MANIFEST,'/offline-sw.js','/_headers',LEDGER].includes(p)&&!map.has(p),'reserved/duplicate path');
    assert(Number.isSafeInteger(f.size)&&f.size>=0&&f.size<=MAX_FILE&&hex.test(f.sha256),'invalid asset descriptor');
    total+=f.size;assert(total<=MAX_TOTAL,'manifest size cap');map.set(p,f);
  }
  for(const p of ['/index.html','/offline-register.js','/runtime-assets/manifest.json','/runtime-assets/fixture.test','/vendor/unkernel/web.mjs','/vendor/unkernel/unkernel.wasm','/go-lab/manifest.json'])assert(map.has(p),'missing required '+p);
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
  const b=await bounded(r,f.size);assert(b.length===f.size&&await sha(b)===f.sha256,'asset digest mismatch '+p);
}
const nameOK=n=>n===null||(typeof n==='string'&&n.startsWith(PREFIX)&&hex.test(n.slice(PREFIX.length)));
async function readLedger(){
  const r=await (await caches.open(META)).match(url(LEDGER));
  if(!r)return {active:null,previous:null};
  const data=await r.json();assert(nameOK(data.active)&&nameOK(data.previous),'invalid cache ledger');return data;
}
const lock=fn=>navigator.locks.request('forgelab-f3-cache-v1',fn);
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
    for(const [p,f] of manifest.map){const r=await fetchStatic(p,abort.signal);await verifyResponse(r.clone(),p,f);await c.put(url(p),r);}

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
  }catch(e){console.warn('F3 conservative GC deferred',e);}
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
      e.ports[0].postMessage({ready:true,id:ID});
    }catch{e.ports[0].postMessage({ready:false,id:ID});}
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
  await verifyResponse(r.clone(),p,map.get(p));return r;
}
self.addEventListener('fetch',e=>{
  const r=e.request,u=new URL(r.url);
  if(r.method==='GET'&&u.origin===origin)e.respondWith(serve(r).catch(()=>new Response('ForgeLab cache unavailable',{status:503})));
});
