import {validate,validateSource,validateModule,ID,REVISION,RELEASE,KERNEL_SHA256,CHECKS,BoundedOutput,GO_VERSION} from "./protocol.mjs";
import {loadCompiler,compileGuest,compileModuleGuest} from "./compiler.mjs";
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
async function run(data) {
  const out = new BoundedOutput();
  let vm, digest, sourceDigest, moduleDigest, exitCode=null, reason="artifact_error";
  try {
    const editable=!!data && Object.hasOwn(data,"request");
    const moduleMode=editable && Object.hasOwn(data,"module");
    const request=editable?data.request:data;
    let source, module;
    if(editable){
      if(moduleMode){
        if(Object.keys(data).length!==2)throw Error("invalid module envelope");
        module=validateModule(data.module);
      } else {
        if(Object.keys(data).length!==2||!Object.hasOwn(data,"source"))throw Error("invalid editor envelope");
        source=validateSource(data.source);sourceDigest=await sha256(new TextEncoder().encode(source));
      }
    }
    validate(request);
    const manifest = JSON.parse(new TextDecoder().decode(await readBounded(ASSETS+"manifest.json",4096)));
    if (manifest.experiment !== ID || manifest.revision !== REVISION || manifest.unkernel !== RELEASE ||
        manifest.arch !== "linux/arm64" || manifest.go !== GO_VERSION || manifest.kernel_sha256 !== KERNEL_SHA256 ||
        !/^[a-f0-9]{64}$/.test(manifest.artifact_sha256)) throw new Error("manifest mismatch");
    if(editable)self.postMessage({kind:"progress",phase:"loading_toolchain"});
    let moduleManifest;
    if (module) {
      const files=[];
      for (const {path,content} of module.files) files.push({path,sha256:await sha256(new TextEncoder().encode(content))});
      moduleManifest={module_path:module.module_path,files};
    }
    const moduleManifestBytes=moduleManifest && new TextEncoder().encode(JSON.stringify(moduleManifest));
    moduleDigest=moduleManifestBytes && await sha256(moduleManifestBytes);
    const [kernel,payload] = await Promise.all([
      readBounded("/vendor/unkernel/unkernel.wasm",25*1024*1024),
      editable?loadCompiler(readBounded,sha256):readBounded(ASSETS+"fixture.test",25*1024*1024)
    ]);
    if (await sha256(kernel) !== KERNEL_SHA256 || (!editable && await sha256(payload) !== manifest.artifact_sha256))
      throw new Error("digest mismatch");
    reason="start_error";
    const sdkURL = new URL(SDK,self.location.origin).href;
    const {createKernel,checkSupport} = await import(/* @vite-ignore */ sdkURL);
    const support = await checkSupport();
    if (!support.ok) throw new Error("browser lacks JSPI: "+support.problems.join("; "));
    const moduleFs=module && {"module.json":moduleManifestBytes,"files":Object.fromEntries(module.files.map(f=>[f.path,new TextEncoder().encode(f.content)]))};
    vm = await createKernel({kernel,memoryMiB:editable?768:256,memoryFallbackMiB:[],cpus:1,worker:false,
      mounts:editable?{"/mnt/lab":{fs:moduleMode?moduleFs:{"lab.tar.gz":payload,"user.go":source},readOnly:true}}:
        {"/mnt/fixture":{fs:{"fixture.test":payload},readOnly:true}}});
    // Base initramfs only, no distro/network/persistent disk or host commands.
    // 9p exports only the approved bytes. Copy and hash the actual guest file.
    async function setup(args) {
      const r=await vm.exec("/bin/busybox",args,{maxBuffer:4096});
      if (r.exitCode !== 0) throw new Error("guest setup failed");
      return r.stdout;
    }
    if(editable){
      reason="compile_error";self.postMessage({kind:"progress",phase:"compiling"});
      digest=moduleMode ? await compileModuleGuest(vm,moduleDigest,module,out,setup) : await compileGuest(vm,sourceDigest,out,setup);
      self.postMessage({kind:"progress",phase:"linked"});
    } else {
      await setup(["cp","/mnt/fixture/fixture.test","/tmp/fixture.test"]);
      await setup(["chmod","500","/tmp/fixture.test"]);
      if ((await setup(["sha256sum","/tmp/fixture.test"])).trim().split(/\s+/)[0] !== manifest.artifact_sha256) {
        reason="artifact_error"; throw new Error("guest artifact digest mismatch");
      }
      digest=manifest.artifact_sha256;
    }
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
  return {reason,exit_code:exitCode,...(digest?{artifact_sha256:digest}:{}),...(sourceDigest?{source_sha256:sourceDigest}:{}),...(moduleDigest?{module_manifest_sha256:moduleDigest,test_binary_sha256:digest}:{}),output:out.text(),output_truncated:out.truncated};
}
self.onmessage = async ({data}) => {
  if (started) return;
  started=true;
  const result=await run(data);
  self.postMessage({kind:"result",result});
};
