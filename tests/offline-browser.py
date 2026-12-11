#!/usr/bin/env python3
"""Linux isolated Chromium tests. Never use a production URL or browser profile."""
import argparse, hashlib, http.server, json, mimetypes, pathlib, socket, tempfile, threading, time, os, signal, subprocess, ssl
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect
p=argparse.ArgumentParser()
p.add_argument('--versions',required=True)
p.add_argument('--chromium',required=True)
p.add_argument('--tls-cert')
p.add_argument('--tls-key')
args=p.parse_args()
assert bool(args.tls_cert)==bool(args.tls_key),'TLS certificate and key must be supplied together'
root=pathlib.Path(args.versions)
state={'version':'v1','fault':None,'requests':[],'offline':False}
stall=threading.Event(); release_stall=threading.Event()
prefix='forgelab-offline-v2-'
ids={v:hashlib.sha256((root/v/'offline-manifest.json').read_bytes()).hexdigest() for v in ('v1','v2','v3')}
manifests={v:json.loads((root/v/'offline-manifest.json').read_bytes()) for v in ids}
assert all(m['format']==3 and m['contract_version']==2 and 'runner' not in m for m in manifests.values())
assert all(m['runners']==manifests['v1']['runners'] for m in manifests.values())
# This existing learning/runtime regression selects the errgroup identity
# explicitly, rather than treating the first member as execution authority.
def errgroup(m):
    matches=[r for r in m['runners'] if (r['experiment'],r['revision'])==('go-errgroup-cancellation','v2')]
    assert len(matches)==1, 'exact errgroup identity required'
    return matches[0]
runners={v:errgroup(m) for v,m in manifests.items()}
runner=runners['v1']
bundle='runner-v2/'+runner['manifest_sha256']+'/'
part='/'+runner['chunks'][1]['path']
first_part='/'+runner['chunks'][0]['path']
guests={v:root/v/manifests[v]['worker'] for v in ids}
guest_hash={v:hashlib.sha256(f.read_bytes()).hexdigest() for v,f in guests.items()}
assert len(set(ids.values()))==3 and len(set(guest_hash.values()))==3
assert len(set(f.name for f in guests.values()))==1
class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def do_GET(self):
        from urllib.parse import urlsplit
        path=urlsplit(self.path).path; v=state['version']; fault=state['fault']
        state['requests'].append((v,path,fault))
        if state['offline']:
            self.connection.close();return
        # Match Pages canonical HTML routing. Never follow redirects while staging.
        if path=='/index.html':
            self.send_response(308);self.send_header('Location','/');self.send_header('Content-Length','0');self.end_headers();return
        if fault=='redirect-asset' and path==part:
            self.send_response(307);self.send_header('Location',first_part);self.send_header('Content-Length','0');self.end_headers();return
        directory=root/v
        if fault=='stale-manifest' and path=='/offline-manifest.json':directory=root/'v1'
        f=directory/(path.lstrip('/') or 'index.html')
        if not f.is_file():self.send_error(404);return
        b=f.read_bytes(); typ=mimetypes.guess_type(str(f))[0] or 'application/octet-stream'
        if f.suffix in ('.js','.mjs'):typ='text/javascript'
        if f.suffix=='.wasm':typ='application/wasm'
        if fault=='corrupt' and path==part:b=bytes([b[0]^1])+b[1:]
        self.send_response(200)
        for k,val in {'Content-Type':typ,'Content-Length':str(len(b)),'Cache-Control':'no-store','Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp','X-Content-Type-Options':'nosniff'}.items():
            if fault=='bad-headers' and path=='/' and k=='Cross-Origin-Embedder-Policy':continue
            self.send_header(k,val)
        self.end_headers()
        try:
            if fault in ('interrupt','stall') and path==part:
                self.wfile.write(b[:131072]);self.wfile.flush()
                if fault=='stall':
                    stall.set()
                    release_stall.wait(45)
                self.connection.shutdown(socket.SHUT_RDWR);self.connection.close();return
            self.wfile.write(b)
        except (BrokenPipeError,ConnectionResetError,OSError):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler)
if args.tls_cert:
    tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);tls.load_cert_chain(args.tls_cert,args.tls_key)
    server.socket=tls.wrap_socket(server.socket,server_side=True)
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'{"https" if args.tls_cert else "http"}://127.0.0.1:{server.server_port}'
def log(event,**kw):print(json.dumps({'test':event,**kw},ensure_ascii=False),flush=True)
def caches(page):return page.evaluate('caches.keys()')
def tag(page):return page.locator('meta[name=forgelab-f3-test-tag]').get_attribute('content')
def ready(page):
    page.wait_for_function('document.documentElement.dataset.offlineState === "ready"',timeout=90000)
    assert page.evaluate('!!navigator.serviceWorker.controller')
    assert page.evaluate('crossOriginIsolated')
    assert page.evaluate('typeof WebAssembly.Suspending === "function" && typeof WebAssembly.promising === "function"')
    page.wait_for_function('!!document.querySelector("#run") && !document.querySelector("#run").disabled',timeout=90000)
    v=tag(page)
    assert page.evaluate('document.documentElement.dataset.offlineVersion')==ids[v]
    return v
def check_worker(page,v):
    path='/assets/'+guests[v].name
    got=page.evaluate('''async path => {const r=await fetch(path);if(!r.ok)throw Error(r.status);const b=await r.arrayBuffer();return [...new Uint8Array(await crypto.subtle.digest("SHA-256",b))].map(x=>x.toString(16).padStart(2,"0")).join("")}''',path)
    assert got==guest_hash[v],(got,guest_hash[v])
def start_run(page):
    v=ready(page)
    source=(root/v/bundle/'solution.go.txt').read_text()
    page.locator('#console-view').wait_for(state='attached')
    if not page.locator('#console-view').is_visible():page.get_by_role('button',name='打开详情调试区',exact=True).click()
    expect(page.locator('#console-view')).to_be_visible()
    page.locator('#console-source').fill(source)
    assert not page.workers, 'previous Guest Worker still visible'
    # Subscribe before the click: running is emitted before createWorker(), and
    # the browser's worker event is delivered asynchronously to Playwright.
    expected_path='/assets/'+guests[v].name
    with page.expect_event('worker',predicate=lambda w:urlsplit(w.url).path==expected_path,timeout=30000) as created:
        page.locator('#console-run').click()
    worker=created.value
    log('guest_worker_observed',version=v,path=expected_path)
    return v,source,worker
def finish_run(page,run):
    v,source,worker=run
    try:expect(page.locator('#state')).to_have_text('succeeded',timeout=125000)
    except Exception:
        log('GUEST_FAILURE',state=page.locator('#state').text_content(),result=page.locator('#result').text_content());raise
    event=json.loads(page.locator('#result').text_content())
    r=event['result']; identity=runners[v]
    assert event['contract_version']==2 and event['experiment']==identity['experiment'] and event['revision']==identity['revision']
    assert r['exit_code']==0 and len(r['checks'])==5 and all(c['state']=='passed' for c in r['checks'])
    assert r['reason']=='accepted' and r['toolchain_verified'] and not r['output_truncated']
    assert r['manifest_sha256']==identity['manifest_sha256'] and r['artifact_sha256']==identity['artifact_sha256']
    assert r['base_module_sha256']==identity['base_module_sha256']
    assert r['cleanup']=={'guest_stop':'stopped','worker_terminate':'called'}
    assert all(u['state']=='compiled' and u['exit_code']==0 for u in r['compile_units'])
    assert all(t['link_state']=='linked' and t['test_state']=='passed' and t['test_exit_code']==0 for t in r['test_binaries'])
    # Worker.terminate() and the DevTools removal notification are distinct.
    # Allow bounded event delivery, but still require actual worker disappearance.
    deadline=time.monotonic()+5
    while page.workers and time.monotonic()<deadline:
        page.wait_for_timeout(20)
    assert worker not in page.workers and not page.workers, 'Guest Worker did not disappear'
    fixed=json.loads((root/v/bundle/'manifest.json').read_bytes())
    rows=[{k:f[k] for k in ('path','bytes','sha256')} for f in fixed['files'] if f['role'] in ('source','fixture')]
    edit=identity['editor']['path'];raw=source.encode()
    rows=[{'path':edit,'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest()} if f['path']==edit else f for f in rows]
    canonical=json.dumps({'module_path':fixed['module_path'],'files':sorted(rows,key=lambda f:f['path'])},sort_keys=True,separators=(',',':'),ensure_ascii=True).encode('ascii')
    assert r['effective_module_sha256']==hashlib.sha256(canonical).hexdigest()
    check_worker(page,v)
    log('real_guest_accepted',version=v,result=r)
def run(page):finish_run(page,start_run(page))
def update(page,version,fault,expected):
    state.update(version=version,fault=fault)
    page.evaluate('''async () => {const r=await navigator.serviceWorker.getRegistration();window.f3states=[];r.addEventListener('updatefound',()=>{const w=r.installing;if(w){window.f3states.push(w.state);w.addEventListener('statechange',()=>window.f3states.push(w.state));}},{once:true});try{await r.update()}catch(e){window.f3states.push('update-error:'+e)}}''')
    page.wait_for_function('(s)=>window.f3states.includes(s)',arg=expected,timeout=90000)
    log('update_'+expected,version=version,fault=fault,states=page.evaluate('window.f3states'),caches=caches(page))
def activate(ctx,page,version):
    assert page.evaluate('async()=>!!(await navigator.serviceWorker.getRegistration()).waiting')
    assert tag(page)!=version
    check_worker(page,tag(page))
    page.close();time.sleep(0.7)
    page=ctx.new_page();page.goto(base+'/')
    if tag(page)!=version:page.reload()
    assert ready(page)==version;check_worker(page,version)
    log('activate',version=version,caches=caches(page));return page
def offline(ctx,on):
    state['offline']=on;ctx.set_offline(on)
def init(page):
    state['requests'].clear()
    page.goto(base+'/');assert ready(page)=='v1'
    assert prefix+ids['v1'] in caches(page);check_worker(page,'v1')
    assert not any(path=='/index.html' for _,path,_ in state['requests']), 'noncanonical network request'
    assert page.evaluate('async()=> (await fetch("/index.html")).status')==200
    assert not any(path=='/index.html' for _,path,_ in state['requests']), 'cache key not served locally'
    log('canonical_html_route_verified',tls=bool(args.tls_cert))
    log('install_v1',caches=caches(page),isolation=page.evaluate('crossOriginIsolated'))
def crash_case(pw):
    # A separate browser process group and profile; SIGKILL is confined to this test.
    with tempfile.TemporaryDirectory(prefix='forgelab-f3-crash-') as profile:
        portfile=pathlib.Path(profile)/'DevToolsActivePort'
        def launch():
            portfile.unlink(missing_ok=True)
            proc=subprocess.Popen([args.chromium,'--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,start_new_session=True)
            for _ in range(200):
                if portfile.is_file():break
                if proc.poll() is not None:raise RuntimeError('browser exited during launch')
                time.sleep(.1)
            port=portfile.read_text().splitlines()[0]
            b=pw.chromium.connect_over_cdp('http://127.0.0.1:'+port)
            return proc,b,b.contexts[0],b.contexts[0].pages[0]
        def kill(proc):
            if proc.poll() is None:os.killpg(proc.pid,signal.SIGKILL)
            proc.wait(timeout=15)
        state.update(version='v1',fault=None,offline=False)
        proc,b,ctx,page=launch()
        try:
            init(page);state.update(version='v2',fault='stall');stall.clear();release_stall.clear()
            page.evaluate('''() => {navigator.serviceWorker.getRegistration().then(r=>r.update()).catch(()=>{});}''')
            assert stall.wait(30),'candidate never reached partial chunk'
            assert prefix+ids['v2'] in caches(page)
            assert not page.evaluate('''async n=>!!await (await caches.open(n)).match('/offline-manifest.json')''',prefix+ids['v2'])
            log('crash_mid_install',pid=proc.pid,partial_cache=True)
            kill(proc);assert proc.returncode==-signal.SIGKILL
        finally:
            release_stall.set()
            if proc.poll() is None:kill(proc)
        state.update(offline=True,fault=None)
        proc,b,ctx,page=launch()
        try:
            ctx.set_offline(True);page.goto(base+'/');assert ready(page)=='v1';check_worker(page,'v1')
            run(page)
            log('crash_recovered_previous',version='v1')
            offline(ctx,False);update(page,'v2',None,'installed')
            page=activate(ctx,page,'v2')
            log('crash_retry_verified',version='v2')
        finally:
            kill(proc)
            state.update(version='v1',fault=None,offline=False)
with sync_playwright() as pw:
    def launch(profile):return pw.chromium.launch_persistent_context(profile,executable_path=args.chromium,headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-background-networking'])
    with tempfile.TemporaryDirectory(prefix='forgelab-f3-first-failure-') as profile:
        state.update(version='v1',fault='corrupt',offline=False)
        ctx=launch(profile);page=ctx.pages[0]
        page.goto(base+'/')
        page.wait_for_function('document.documentElement.dataset.offlineState === "error"',timeout=90000)
        assert page.locator('#personal-view').count()==0
        assert not page.evaluate('!!navigator.serviceWorker.controller')
        log('first_install_fail_closed',caches=caches(page))
        state.update(fault=None);page.reload();assert ready(page)=='v1'
        log('first_install_retry');ctx.close()
    with tempfile.TemporaryDirectory(prefix='forgelab-f3-profile-') as profile:
        ctx=launch(profile);page=ctx.pages[0];init(page);ctx.close()
        state['offline']=True;ctx=launch(profile);ctx.set_offline(True);page=ctx.pages[0];page.goto(base+'/')
        assert ready(page)=='v1';log('cold_offline_restart',version='v1');run(page);offline(ctx,False)
        for fault in ('interrupt','corrupt','stale-manifest','bad-headers','redirect-asset'):
            update(page,'v2',fault,'redundant')
            assert tag(page)=='v1' and prefix+ids['v1'] in caches(page) and prefix+ids['v2'] not in caches(page)
            offline(ctx,True);page.reload();assert ready(page)=='v1';check_worker(page,'v1')
            if fault=='corrupt':run(page)
            offline(ctx,False)
        # Chrome's quota override is scoped to the loopback origin. No synthetic cache.put stub.
        cdp=ctx.new_cdp_session(page)
        usage=page.evaluate('async()=> (await navigator.storage.estimate()).usage')
        cdp.send('Storage.overrideQuotaForOrigin',{'origin':base,'quotaSize':usage+1024*1024})
        try:
            update(page,'v2',None,'redundant')
            assert prefix+ids['v2'] not in caches(page) and prefix+ids['v1'] in caches(page)
            log('quota_rejected_candidate',usage=usage)
        finally:
            cdp.send('Storage.overrideQuotaForOrigin',{'origin':base});cdp.detach()
        # Two V1 documents are alive while V2 downloads. Run a real V1 Guest.
        state.update(version='v1',fault=None)
        tab=ctx.new_page();tab.goto(base+'/');assert ready(tab)=='v1';check_worker(tab,'v1')
        r=start_run(page);page.wait_for_function('document.querySelector("#state").textContent==="running"')
        assert r[2] in page.workers, 'observed Guest Worker is not live before update'
        update(tab,'v2',None,'installed')
        assert tag(page)==tag(tab)=='v1';check_worker(tab,'v1');finish_run(page,r)
        page.close()
        assert tab.evaluate('async()=>!!(await navigator.serviceWorker.getRegistration()).waiting')
        log('two_tabs_waiting_verified',version='v1')
        page=activate(ctx,tab,'v2');assert prefix+ids['v1'] in caches(page)
        offline(ctx,True);run(page);offline(ctx,False)
        state['requests'].clear();update(page,'v1','corrupt','installed')
        assert not any(x[1]==part for x in state['requests'])
        page=activate(ctx,page,'v1');assert prefix+ids['v2'] in caches(page)
        update(page,'v3',None,'installed');page=activate(ctx,page,'v3')
        assert prefix+ids['v1'] in caches(page) and prefix+ids['v2'] not in caches(page)
        log('cleanup_verified',caches=caches(page))
        # Auth callback navigation retains query, but auth/API responses are not cached.
        page.goto(base+'/?code=test-only&state=test-only');assert ready(page)=='v3'
        assert page.evaluate('location.search')=='?code=test-only&state=test-only'
        assert page.evaluate('async()=> (await fetch("/api/v1/forgelab/access")).status')==404
        assert page.evaluate('async()=> !(await caches.match("/api/v1/forgelab/access"))')
        log('callback_navigation_and_no_api_cache')
        # Deliberately corrupt then remove one cached resource. No network fallback.
        n=prefix+ids['v3']
        page.evaluate('''async ({n,part})=>{const current=await caches.open(n);const old=await caches.open("forgelab-f3-v1-"+"0".repeat(64));await old.put(part,await current.match(part));}''',{'n':n,'part':part})
        page.evaluate('''async ({n,part})=>{const c=await caches.open(n);const r=await c.match(part);const b=new Uint8Array(await r.arrayBuffer());b[0]^=1;await c.put(part,new Response(b,{headers:r.headers}));}''',{'n':n,'part':part})
        before=len([r for r in state['requests'] if r[1]==part])
        assert page.evaluate('async p=> (await fetch(p)).status',part)==503
        assert len([r for r in state['requests'] if r[1]==part])==before
        page.reload();page.wait_for_function('document.documentElement.dataset.offlineState==="error"',timeout=90000)
        assert page.locator('#personal-view').count()==0
        log('at_rest_corruption_fail_closed')
        page.evaluate('''async ({n,part})=> (await caches.open(n)).delete(part)''',{'n':n,'part':part})
        assert page.evaluate('async p=> (await fetch(p)).status',part)==503
        assert len([r for r in state['requests'] if r[1]==part])==before
        log('evicted_entry_fail_closed')
        ctx.close()
    crash_case(pw)
log('PASS',ids=ids,worker_sha256=guest_hash,chromium=args.chromium,tls=bool(args.tls_cert))
server.shutdown()
