// Fixed G4 admission probe. No active Runner, registration, edits or test execution.
import {verifyBinding,verifyArtifact,sha256} from "/contract/validation.mjs";
import {createKernel,checkSupport} from "/vendor/unkernel/web.mjs";
const check=(ok,detail)=>{if(!ok)throw Error(detail)};
const get=async(path,cap)=>{
  const r=await fetch(path,{redirect:"error"});
  check(r.ok,"resource unavailable: "+path);
  const b=new Uint8Array(await r.arrayBuffer());
  check(b.byteLength<=cap,"resource size: "+path);return b;
};
let vm;
self.onmessage=async({data:expected})=>{
 const report={status:"FAILED",guest_stop:"NOT_STARTED",target_test_execution:"NOT_RUN",
               runner_v2_acceptance:"NOT_RUN",registration:"NOT_RUN"};
 try{
  const raw=await get("/candidate/manifest.json",262144);
  check(await sha256(raw)===expected.manifest,"fixed manifest digest");
  const binding=JSON.parse(new TextDecoder().decode(await get("/candidate/registry.json",262144)));
  const c=await verifyBinding(raw,binding);
  const m=c.manifest, chunks=[];
  for(const d of m.artifact.chunks)chunks.push({index:d.index,
     data:await get("/candidate/part-"+String(d.index).padStart(2,"0")+".bin",d.bytes)});
  const v=await verifyArtifact(c,chunks);
  check(v.artifactSha256===expected.artifact && v.baseModuleSha256===expected.base,"candidate identity");
  report.manifest_sha256=v.manifestSha256;
  report.artifact_sha256=v.artifactSha256;
  report.base_module_sha256=v.baseModuleSha256;
  report.files=v.files.length;report.expanded_bytes=v.expandedBytes;
  const files=Object.create(null);
  for(const f of v.files){
   const segments=f.path.split("/");let dir=files;
   for(const p of segments.slice(0,-1)){
    if(!Object.hasOwn(dir,p))dir[p]=Object.create(null);dir=dir[p];
   }
   dir[segments.at(-1)]=v.readFile(f.path);
  }
  const sums=new TextEncoder().encode(v.files.map(f=>f.sha256+"  "+f.path+"\n").join(""));
  const kernel=await get("/vendor/unkernel/unkernel.wasm",25*1024*1024);
  check(await sha256(kernel)===expected.kernel,"kernel digest mismatch");
  const support=await checkSupport();check(support.ok,"browser support: "+JSON.stringify(support.problems));
  const env={LANG:"C",LC_ALL:"C",TZ:"UTC",GOMAXPROCS:"1",GOOS:"linux",GOARCH:"arm64",GOARM64:"v8.0",CGO_ENABLED:"0"};
  vm=await createKernel({kernel,memoryMiB:768,memoryFallbackMiB:[],cpus:1,worker:false,
    mounts:{"/mnt/g4-reference":{fs:{files,"input.sha256":sums},readOnly:true}}});
  report.guest_stop="UNCONFIRMED";report.configured_memory_mib=768;report.configured_cpus=1;
  const run=async(file,args,opts={})=>{
   const r=await vm.exec(file,args,{env,maxBuffer:65536,...opts});
   check(r.exitCode===0,"Guest "+file+" "+args[0]+" exit "+r.exitCode+": "+String(r.stderr).slice(-512));return r.stdout;
  };
  const bb=(args,opts)=>run("/bin/busybox",args,opts);
  report.arch=(await bb(["uname","-m"])).trim();check(report.arch==="aarch64","wrong architecture");
  const mem=(await bb(["cat","/proc/meminfo"])).match(/^MemTotal:\s+(\d+)\s+kB/m);
  check(mem,"missing guest memory observation");report.memtotal_kib=Number(mem[1]);
  const cpu=(await bb(["cat","/proc/cpuinfo"])).match(/^processor\s*:/gm)??[];
  report.observed_processors=cpu.length;check(cpu.length===1,"unexpected CPU count");
  const denied=await vm.exec("/bin/busybox",["touch","/mnt/g4-reference/should-not-exist"],{env,maxBuffer:4096});
  check(denied.exitCode!==0,"read-only mount accepted write");
  report.readonly_write_exit=denied.exitCode;
  const input="/tmp/forgelab/input", out="/tmp/forgelab/out";
  await bb(["mkdir","-p",input,out]);
  await bb(["cp","-R","/mnt/g4-reference/files/.",input]);
  const checked=await bb(["sha256sum","-c","/mnt/g4-reference/input.sha256"],{cwd:input});
  const lines=checked.trim().split(/\r?\n/);
  check(lines.length===v.files.length && v.files.every((f,i)=>lines[i]===f.path+": OK"),
        "Guest file readback coverage: "+lines.length);
  report.guest_files_verified=lines.length;
  await bb(["chmod","500",input+"/tool/compile",input+"/tool/link"]);
  report.tools={};
  for(const tool of ["compile","link"]){
   const version=(await run(input+"/tool/"+tool,["-V=full"],{cwd:input})).trim();
   check(version===tool+" version go1.27.4" || version.startsWith(tool+" version go1.27.4 "),"tool version");
   report.tools[tool]=version;
  }
  // Exactly one fixed leaf unit: this is not a general DAG executor.
  const name=m.module_path+"/internal/acceptance";
  const u=m.compile_units.find(x=>x.kind==="package" && x.package===name);
  check(u && u.imports.every(x=>x.provider!=="unit"),"fixed leaf unit");
  const output=out+"/"+await sha256(new TextEncoder().encode(u.id))+".a";
  const proc=await vm.spawn(input+"/tool/compile",["-p",u.compiler_path,
    "-lang="+m.toolchain.language,"-complete","-pack","-importcfg",input+"/"+u.importcfg,
    "-o",output,...u.files.map(p=>input+"/"+p)],{cwd:input,env,pty:false});
  const stdin=proc.stdin.getWriter();try{await stdin.close()}finally{stdin.releaseLock()}
  let bytes=0;const prefix=new Uint8Array(65536);let size=0;
  async function drain(stream){
    const r=stream.getReader();try{for(;;){const {done,value}=await r.read();if(done)break;
     bytes+=value.byteLength;const n=Math.min(value.byteLength,prefix.length-size);
     prefix.set(value.subarray(0,n),size);size+=n;
    }}finally{r.releaseLock()}
  }
  const [end]=await Promise.all([proc.ended,drain(proc.stdout),drain(proc.stderr)]);
  report.compile={unit:u.id,exit:end.type==="exit"?end.code:null,end_type:end.type,
                  output_bytes:bytes,output_truncated:bytes>size};
  check(end.type==="exit" && end.code===0 && bytes===size,
    "real leaf compile failed: "+new TextDecoder().decode(prefix.subarray(0,size)));
  const sum=(await bb(["sha256sum",output])).trim().split(/\s+/)[0];
  check(/^[0-9a-f]{64}$/.test(sum),"missing compile digest");
  report.compile.archive_sha256=sum;
  report.compile.archive_bytes=Number((await bb(["stat","-c","%s",output])).trim());
  check(Number.isSafeInteger(report.compile.archive_bytes)&&report.compile.archive_bytes>0,"empty compile output");
  report.status="GUEST_INPUT_AND_LEAF_COMPILE_PASS";
 }catch(e){report.error=String(e?.message??e)}
 finally{
  if(vm){try{const ended=await vm.stop();report.guest_stop=(ended.kind==="stopped"||(ended.kind==="halt"&&ended.code===0))?"CONFIRMED":"FAILED";
   report.guest_stop_kind=ended.kind;if(report.guest_stop!=="CONFIRMED")report.status="FAILED";
  }catch(e){report.guest_stop="FAILED";report.error=String(e);report.status="FAILED"}}
  self.postMessage(report);
 }
};
