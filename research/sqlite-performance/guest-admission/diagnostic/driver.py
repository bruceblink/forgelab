import contextlib,functools,http.server,json,pathlib,threading,sys
from playwright.sync_api import sync_playwright
root=pathlib.Path(sys.argv[1])
class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cross-Origin-Opener-Policy","same-origin")
        self.send_header("Cross-Origin-Embedder-Policy","require-corp")
        super().end_headers()
    def log_message(self,*args): pass
with http.server.ThreadingHTTPServer(("127.0.0.1",0),functools.partial(Handler,directory=str(root))) as server:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    with sync_playwright() as p:
        browser=p.chromium.launch()
        try:
            page=browser.new_page()
            page.goto("http://127.0.0.1:%s/"%server.server_port)
            assert page.evaluate("crossOriginIsolated")
            page.evaluate("""() => {window.result=null;const w=new Worker('/probe.mjs',{type:'module'});w.onmessage=e=>{window.result=e.data;w.terminate()};w.onerror=e=>{window.result={errors:[e.message]};w.terminate()};}""")
            page.wait_for_function("window.result !== null",timeout=125000)
            report=page.evaluate("window.result")
            report["browser_version"]=browser.version
            (root/"report.json").write_text(json.dumps(report,indent=2)+"\n")
            (root/"guest-probe.log").write_text(report.get("stdout","")+report.get("stderr",""))
            print(json.dumps({k:v for k,v in report.items() if k not in ("stdout","stderr")},indent=2))
            print((root/"guest-probe.log").read_text()[-5000:])
        finally:browser.close()
