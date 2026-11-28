import {validate,ID,REVISION,RELEASE,KERNEL_SHA256,CHECKS,BoundedOutput} from "./protocol.mjs";
const ASSETS = "/runtime-assets/";
const SDK = "/vendor/unkernel/web.mjs";
let started = false;
async function readBounded(path,limit) {
  const response = await fetch(path,{credentials:"same-origin",redirect:"error"});
  if (!response.ok || !response.body) throw new Error("asset unavailable: "+path);
  const reader = response.body.getReader(), parts = [];
  let size=0;
  try {
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { await reader.cancel(); throw new Error("asset too large"); }
      parts.push(value);
    }
  } finally { reader.releaseLock(); }
  const out = new Uint8Array(size);
  let p=0; for (const part of parts) {out.set(part,p);p+=part.length;}
  return out;
}
async function sha256(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
}
async function run(request) {
  const out = new BoundedOutput();
  let vm, digest, exitCode=null, reason="artifact_error";
  try {
    validate(request);
    const manifest = JSON.parse(new TextDecoder().decode(await readBounded(ASSETS+"manifest.json",4096)));
    if (manifest.experiment !== ID || manifest.revision !== REVISION || manifest.unkernel !== RELEASE ||
        manifest.arch !== "linux/arm64" || manifest.kernel_sha256 !== KERNEL_SHA256 ||
        !/^[a-f0-9]{64}$/.test(manifest.artifact_sha256)) throw new Error("manifest mismatch");
    const [kernel,fixture] = await Promise.all([
      readBounded("/vendor/unkernel/unkernel.wasm",25*1024*1024),
      readBounded(ASSETS+"fixture.test",25*1024*1024)
    ]);
    if (await sha256(kernel) !== KERNEL_SHA256 || await sha256(fixture) !== manifest.artifact_sha256)
      throw new Error("digest mismatch");
    reason="start_error";
    const sdkURL = new URL(SDK,self.location.origin).href;
    const {createKernel,checkSupport} = await import(/* @vite-ignore */ sdkURL);
    const support = await checkSupport();
    if (!support.ok) throw new Error("browser lacks JSPI: "+support.problems.join("; "));
    vm = await createKernel({kernel,memoryMiB:256,memoryFallbackMiB:[],cpus:1,worker:false,
      mounts:{"/mnt/fixture":{fs:{"fixture.test":fixture},readOnly:true}}});
    // Base initramfs only, no distro/network/persistent disk or host commands.
    // 9p exports only the approved bytes. Copy and hash the actual guest file.
    async function setup(args) {
      const r=await vm.exec("/bin/busybox",args,{maxBuffer:4096});
      if (r.exitCode !== 0) throw new Error("guest setup failed");
      return r.stdout;
    }
    await setup(["cp","/mnt/fixture/fixture.test","/tmp/fixture.test"]);
    await setup(["chmod","500","/tmp/fixture.test"]);
    if ((await setup(["sha256sum","/tmp/fixture.test"])).trim().split(/\s+/)[0] !== manifest.artifact_sha256) {
      reason="artifact_error"; throw new Error("guest artifact digest mismatch");
    }
    digest=manifest.artifact_sha256;
    reason="process_error";
    const proc = await vm.spawn("/tmp/fixture.test",
      ["-test.v","-test.run=^("+CHECKS.join("|")+")$","-test.count=1","-test.timeout=0"],
      {pty:false,cwd:"/tmp",env:{LANG:"C",LC_ALL:"C",TZ:"UTC",GOMAXPROCS:"2"}});
    const stdin=proc.stdin.getWriter();
    try {await stdin.close();} finally {stdin.releaseLock();}
    let announcedOutput=false;
    async function drain(stream) {
      const reader=stream.getReader();
      try {
        while(true){
          const {done,value}=await reader.read();
          if(done)return;
          out.write(value);
          if(value.byteLength && !announcedOutput){
            announcedOutput=true;
            self.postMessage({kind:"progress",phase:"guest_output"});
          }
        }
      }
      finally {reader.releaseLock();}
    }
    const [end] = await Promise.all([proc.ended,drain(proc.stdout),drain(proc.stderr)]);
    if (end.type === "exit") {exitCode=end.code; reason="executed";}
    else if (end.type === "signal") {exitCode=-1; reason="executed";}
    // lost/closed is a process failure, never a success.
  } catch (e) {
    out.write(new TextEncoder().encode("\nRunner: "+String(e?.message ?? e)+"\n"));
  } finally {
    if (vm) {
      try {
        const ended=await vm.stop();
        if (ended.kind !== "stopped" && !(ended.kind === "halt" && ended.code === 0)) reason="cleanup_error";
      } catch {reason="cleanup_error";}
    }
  }
  return {reason,exit_code:exitCode,...(digest?{artifact_sha256:digest}:{}),output:out.text(),output_truncated:out.truncated};
}
self.onmessage = async ({data}) => {
  if (started) return;
  started=true;
  const result=await run(data);
  self.postMessage({kind:"result",result});
};
