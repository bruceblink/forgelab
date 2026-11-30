#!/usr/bin/env python3
"""Real Chromium, exact CI artifact. Requires python playwright + chromium."""
import argparse, hashlib, http.server, json, mimetypes, pathlib, socket, tempfile, threading, time
from playwright.sync_api import sync_playwright, expect
p=argparse.ArgumentParser();p.add_argument('--versions',default='/tmp/f3');p.add_argument('--chromium',default='/usr/bin/chromium');args=p.parse_args()
root=pathlib.Path(args.versions); state={'version':'v1','fault':None,'requests':[],'offline':False}; prefix='forgelab-f3-v1-'
ids={v:hashlib.sha256((root/v/'offline-manifest.json').read_bytes()).hexdigest() for v in ('v1','v2','v3')}
class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def do_GET(self):
        from urllib.parse import urlsplit
        path=urlsplit(self.path).path; v=state['version']; fault=state['fault'];state['requests'].append((v,path,fault))
        if state['offline']:
            self.connection.shutdown(socket.SHUT_RDWR);self.connection.close();return
        f=root/v/(path.lstrip('/') or 'index.html')
        if not f.is_file():self.send_error(404);return
        b=f.read_bytes(); typ=mimetypes.guess_type(str(f))[0] or 'application/octet-stream'
        if f.suffix in ('.js','.mjs'):typ='text/javascript'
        if f.suffix=='.wasm':typ='application/wasm'
        if fault=='corrupt' and path=='/go-lab/part-01.bin': b=bytes([b[0]^1])+b[1:]
        self.send_response(200);self.send_header('Content-Type',typ);self.send_header('Content-Length',str(len(b)));self.send_header('Cache-Control','no-store');self.send_header('Cross-Origin-Opener-Policy','same-origin');self.send_header('Cross-Origin-Embedder-Policy','require-corp');self.send_header('X-Content-Type-Options','nosniff');self.end_headers()
        try:
            if fault=='interrupt' and path=='/go-lab/part-01.bin':
                self.wfile.write(b[:131072]);self.wfile.flush();self.connection.shutdown(socket.SHUT_RDWR);self.connection.close();return
            self.wfile.write(b)
        except (BrokenPipeError,ConnectionResetError):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler);threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_port}'
def log(event,**kw):print(json.dumps({'test':event,**kw},ensure_ascii=False),flush=True)
def caches(page):return page.evaluate('caches.keys()')
def tag(page):return page.locator('meta[name=forgelab-f3-test-tag]').get_attribute('content')
def controller(page):return page.evaluate('!!navigator.serviceWorker.controller')
def run(page,editable=True):
    page.wait_for_function('document.documentElement.dataset.offlineState === "ready"',timeout=60000)
    assert page.evaluate('crossOriginIsolated'), 'crossOriginIsolated false'
    assert page.evaluate('typeof WebAssembly.Suspending === "function" && typeof WebAssembly.promising === "function"'), 'JSPI unsupported'
    source=(root/'v1/go-lab/solution.go.txt').read_text()
    page.locator('#console-view').wait_for(state='attached')
    if not page.locator('#console-view').is_visible():page.get_by_role('button',name='打开详情调试区',exact=True).click()
    expect(page.locator('#console-view')).to_be_visible();page.locator('#console-source').fill(source);page.locator('#console-run').click()
    try:expect(page.locator('#state')).to_have_text('succeeded',timeout=125000)
    except Exception:
        log('GUEST_FAILURE',state=page.locator('#state').text_content(),result=page.locator('#result').text_content());raise
    r=json.loads(page.locator('#result').text_content())['result'];assert r['exit_code']==0 and len(r['checks'])==5 and all(c['state']=='passed' for c in r['checks']);assert len(page.workers)==0
    assert r['source_sha256']==hashlib.sha256(source.encode()).hexdigest();assert 'compile version go1.27.4' in r['output'] and 'link version go1.27.4' in r['output']
    log('real_guest_accepted',version=tag(page),editable=editable,result=r);return r

def update(page,version,fault,expected):
    state.update(version=version,fault=fault)
    page.evaluate('''async () => { const r=await navigator.serviceWorker.getRegistration(); window.f3states=[]; r.addEventListener('updatefound',()=>{const w=r.installing; if(w){window.f3states.push(w.state);w.addEventListener('statechange',()=>window.f3states.push(w.state));}},{once:true}); try {await r.update()}catch(e){window.f3states.push('update-error:'+e)} }''')
    page.wait_for_function('(s)=>window.f3states.includes(s)',arg=expected,timeout=60000)
    log('update_'+expected,version=version,fault=fault,states=page.evaluate('window.f3states'),caches=caches(page))
def activate(ctx,page,version):
    assert page.evaluate('async()=>!!(await navigator.serviceWorker.getRegistration()).waiting')
    before=tag(page);assert before!=version
    assert page.evaluate('''async()=> (await (await fetch('/index.html')).text()).includes('content="'+document.querySelector('meta[name=forgelab-f3-test-tag]').content+'"')''')
    page.close();time.sleep(0.7)
    page=ctx.new_page();page.goto(base+'/');page.wait_for_function('!!navigator.serviceWorker.controller',timeout=15000)
    if tag(page)!=version: page.reload();page.wait_for_function('!!navigator.serviceWorker.controller')
    assert tag(page)==version,(tag(page),version);assert page.evaluate('crossOriginIsolated')
    log('activate',version=version,caches=caches(page));return page
with tempfile.TemporaryDirectory(prefix='forgelab-f3-profile-') as profile, sync_playwright() as pw:
    def launch():return pw.chromium.launch_persistent_context(profile,executable_path=args.chromium,headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-background-networking'])
    ctx=launch();page=ctx.pages[0];page.on('console',lambda m:print('CONSOLE',m.type,m.text,flush=True) if m.type=='error' else None)
    page.goto(base+'/');page.wait_for_function('document.documentElement.dataset.offlineState === "ready"',timeout=60000);page.wait_for_function('!!navigator.serviceWorker.controller');assert tag(page)=='v1';assert prefix+ids['v1'] in caches(page);log('install_v1',caches=caches(page),isolation=page.evaluate('crossOriginIsolated'));ctx.close()
    state['offline']=True;ctx=launch();ctx.set_offline(True);page=ctx.pages[0];page.goto(base+'/');page.wait_for_function('!!navigator.serviceWorker.controller');assert tag(page)=='v1';log('cold_offline_restart',controller=controller(page),tag=tag(page));run(page)
    state['offline']=False;ctx.set_offline(False)
    for fault in ('interrupt','corrupt'):
        update(page,'v2',fault,'redundant');assert tag(page)=='v1' and prefix+ids['v1'] in caches(page) and prefix+ids['v2'] not in caches(page)
        state['offline']=True;ctx.set_offline(True);page.reload();assert tag(page)=='v1';assert controller(page)
        if fault=='corrupt':run(page)
        state['offline']=False;ctx.set_offline(False)
    update(page,'v2',None,'installed');assert tag(page)=='v1';page=activate(ctx,page,'v2');assert prefix+ids['v1'] in caches(page)
    state['requests'].clear();update(page,'v1','corrupt','installed');assert not any(x[1]=='/go-lab/part-01.bin' for x in state['requests']);page=activate(ctx,page,'v1');assert prefix+ids['v2'] in caches(page)
    update(page,'v3',None,'installed');page=activate(ctx,page,'v3');assert prefix+ids['v1'] in caches(page) and prefix+ids['v2'] not in caches(page);log('cleanup_verified',caches=caches(page));ctx.close()
log('PASS',ids=ids,chromium=args.chromium)
server.shutdown()
