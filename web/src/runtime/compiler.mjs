import {ID,REVISION,MAX_OUTPUT,GO_VERSION} from "./protocol.mjs";
const DIR="/go-lab/";
const MAX_BUNDLE=96*1024*1024, MAX_CHUNK=8*1024*1024;
const hex=/^[a-f0-9]{64}$/;
const pkg="github.com/bruceblink/forgelab/experiments/go-errgroup-cancellation/starter";
export async function loadCompiler(readBounded,sha256) {
  const m=JSON.parse(new TextDecoder().decode(await readBounded(DIR+"manifest.json",8192)));
  if(m.format!==1||m.experiment!==ID||m.revision!==REVISION||m.go!==GO_VERSION||m.arch!=="linux/arm64"||
      !Number.isSafeInteger(m.bytes)||m.bytes<1||m.bytes>MAX_BUNDLE||!hex.test(m.sha256)||
      !Array.isArray(m.chunks)||m.chunks.length<1||m.chunks.length>12)throw Error("invalid compiler manifest");
  let total=0;
  for(const [i,c] of m.chunks.entries()){
    if(c.name!=="part-"+String(i).padStart(2,"0")+".bin"||!Number.isSafeInteger(c.bytes)||c.bytes<1||c.bytes>MAX_CHUNK||!hex.test(c.sha256))throw Error("invalid compiler chunk");
    total+=c.bytes;
  }
  if(total!==m.bytes)throw Error("compiler size mismatch");
  const bundle=new Uint8Array(total);
  let offset=0;
  for(const c of m.chunks){
    const bytes=await readBounded(DIR+c.name,c.bytes);
    if(bytes.byteLength!==c.bytes||await sha256(bytes)!==c.sha256)throw Error("compiler chunk digest mismatch");
    bundle.set(bytes,offset);offset+=bytes.byteLength;
  }
  if(await sha256(bundle)!==m.sha256)throw Error("compiler bundle digest mismatch");
  return bundle;
}
export async function compileGuest(vm,sourceDigest,out,setup) {
  const path="/tmp/lab", env={LANG:"C",LC_ALL:"C",TZ:"UTC",GOMAXPROCS:"1",GOROOT:path,GOOS:"linux",GOARCH:"arm64",GOARM64:"v8.0"};
  await setup(["mkdir","-p",path]);
  await setup(["tar","-xzf","/mnt/lab/lab.tar.gz","-C",path]);
  await setup(["cp","/mnt/lab/user.go",path+"/user.go"]);
  if((await setup(["sha256sum",path+"/user.go"])).trim().split(/\s+/)[0]!==sourceDigest)
    throw Error("source digest mismatch inside Guest");
  async function cmd(file,args){
    try{
      const r=await vm.exec(path+"/bin/"+file,args,{cwd:path,env,maxBuffer:MAX_OUTPUT,encoding:"buffer"});
      out.write(r.stdout);out.write(r.stderr);
      if(r.exitCode!==0)throw Error(file+" returned "+String(r.exitCode));
    }catch(e){if(e?.code==="ENOBUFS")out.truncated=true;throw e;}
  }
  // Verify the actual guest executables before using their object format.
  for(const tool of ["compile","link"]){
    const version=await vm.exec(path+"/bin/"+tool,["-V=full"],{cwd:path,env,maxBuffer:4096});
    const expected=tool+" version "+GO_VERSION;
    if(version.exitCode!==0||!(version.stdout.trim()===expected||version.stdout.trim().startsWith(expected+" ")))throw Error("Guest "+tool+" version mismatch");
    out.write(new TextEncoder().encode(version.stdout.trim()+"\n"));
  }
  await cmd("compile",["-p",pkg,"-lang=go1.22","-complete","-pack","-importcfg",path+"/user.cfg","-o",path+"/starter.a",path+"/user.go",path+"/acceptance_test.go"]);
  await cmd("compile",["-p","main","-lang=go1.22","-complete","-pack","-importcfg",path+"/testmain.cfg","-o",path+"/testmain.a",path+"/testmain.go"]);
  await cmd("link",["-importcfg",path+"/link.cfg","-buildmode=exe","-X","testing.testBinary=1","-o","/tmp/fixture.test",path+"/testmain.a"]);
  const digest=(await setup(["sha256sum","/tmp/fixture.test"])).trim().split(/\s+/)[0];
  if(!hex.test(digest))throw Error("compiled artifact digest missing");
  return digest;
}

// Compile a complete module supplied as a fixed list of Go files. The module
// path and file set are validated by protocol.mjs before this function runs.
export async function compileModuleGuest(vm,moduleDigest,module,out,setup) {
  const path="/tmp/lab", env={LANG:"C",LC_ALL:"C",TZ:"UTC",GOMAXPROCS:"1",GOROOT:path,GOOS:"linux",GOARCH:"arm64",GOARM64:"v8.0"};
  await setup(["mkdir","-p",path,"/tmp/module"]);
  const goFiles=[];
  for (const file of module.files) {
    const target=path+"/module/"+file.path;
    const parent=target.slice(0,target.lastIndexOf("/"));
    await setup(["mkdir","-p",parent]);
    await setup(["cp","/mnt/lab/files/"+file.path,target]);
    goFiles.push(target);
  }
  const manifest=JSON.stringify({module_path:module.module_path,files:module.files.map(f=>({path:f.path,sha256:f.sha256}))});
  if ((await setup(["sha256sum","/mnt/lab/module.json"])).trim().split(/\s+/)[0]!==moduleDigest)
    throw Error("module manifest digest mismatch inside Guest");
  async function cmd(file,args){
    try { const r=await vm.exec(path+"/bin/"+file,args,{cwd:path,env,maxBuffer:MAX_OUTPUT,encoding:"buffer"}); out.write(r.stdout);out.write(r.stderr); if(r.exitCode!==0)throw Error(file+" returned "+String(r.exitCode)); }
    catch(e){if(e?.code==="ENOBUFS")out.truncated=true;throw e;}
  }
  for (const tool of ["compile","link"]) {
    const version=await vm.exec(path+"/bin/"+tool,["-V=full"],{cwd:path,env,maxBuffer:4096});
    const expected=tool+" version "+GO_VERSION;
    if(version.exitCode!==0||!(version.stdout.trim()===expected||version.stdout.trim().startsWith(expected+" ")))throw Error("Guest "+tool+" version mismatch");
    out.write(new TextEncoder().encode(version.stdout.trim()+"\n"));
  }
  const sourceFiles=goFiles.filter(f=>!f.endsWith("_test.go"));
  const testFiles=goFiles.filter(f=>f.endsWith("_test.go"));
  if(!sourceFiles.length||!testFiles.length)throw Error("module must contain Go source and test files");
  await cmd("compile",["-p",pkg,"-lang=go1.22","-complete","-pack","-importcfg",path+"/user.cfg","-o",path+"/starter.a",...sourceFiles,...testFiles]);
  await cmd("compile",["-p","main","-lang=go1.22","-complete","-pack","-importcfg",path+"/testmain.cfg","-o",path+"/testmain.a",path+"/testmain.go"]);
  await cmd("link",["-importcfg",path+"/link.cfg","-buildmode=exe","-X","testing.testBinary=1","-o","/tmp/fixture.test",path+"/testmain.a"]);
  const digest=(await setup(["sha256sum","/tmp/fixture.test"])).trim().split(/\s+/)[0];
  if(!hex.test(digest))throw Error("compiled artifact digest missing");
  return digest;
}
