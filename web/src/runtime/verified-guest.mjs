// G4 verified Guest execution component. One fresh Unkernel Guest per run.
// No experiment-specific commands or precompiled experiment test binaries.
import {ContractError,validateRequest,verifyBinding,verifyArtifact,moduleDigest,sha256}
  from "../../../runner/contract/validation.mjs";

const INPUT="/tmp/forgelab/input", OUT="/tmp/forgelab/out", MOUNT="/mnt/forgelab";
const MAX_OUTPUT=65536;
const encoder=new TextEncoder(), decoder=new TextDecoder("utf-8",{fatal:true});
const hex=/^[a-f0-9]{64}$/;
const env=Object.freeze({LANG:"C",LC_ALL:"C",TZ:"UTC",GOMAXPROCS:"1",GOOS:"linux",
  GOARCH:"arm64",GOARM64:"v8.0",CGO_ENABLED:"0"});
const fail=(code,detail)=>{throw new ContractError(code,detail)};
const check=(ok,code,detail)=>{if(!ok)fail(code,detail)};
const ascii=b=>new TextDecoder("ascii").decode(b);

function elfArm64(bytes){
  return bytes.length>=20&&bytes[0]===127&&bytes[1]===69&&bytes[2]===76&&bytes[3]===70
    &&bytes[4]===2&&bytes[5]===1&&bytes[18]===183&&bytes[19]===0;
}
function archiveCompatible(bytes){
  // Go 1.27.4 package archives begin with the ar header and __.PKGDEF.
  // Check actual pinned object bytes as well as the later Guest readback.
  return bytes.length>68&&ascii(bytes.subarray(0,8))==="!<arch>\n"
    &&ascii(bytes.subarray(8,24)).trim()==="__.PKGDEF"
    &&ascii(bytes.subarray(66,68))===String.fromCharCode(96,10)
    &&ascii(bytes.subarray(68,Math.min(bytes.length,512))).startsWith(
        "go object linux arm64 go1.27.4 GOARM64=v8.0 ");
}
function put(tree,path,data){
  const parts=path.split("/");let dir=tree;
  for(const part of parts.slice(0,-1)){
    if(!Object.hasOwn(dir,part))dir[part]=Object.create(null);
    dir=dir[part];
  }
  dir[parts.at(-1)]=data;
}
// Split digest readbacks by bounded actual diagnostic size, not file count.
function checksumBatches(rows){
  const batches=[];let batch=[],length=0;
  for(const f of rows){
    const size=f.path.length+72;
    if(batch.length&&length+size>24576){batches.push(batch);batch=[];length=0}
    batch.push(f);length+=size;
  }
  if(batch.length)batches.push(batch);return batches;
}
function checksumMount(tree,rows,prefix){
  return checksumBatches(rows).map((batch,index)=>{
    const path=prefix+"/"+index+".sha256";
    put(tree,path,encoder.encode(batch.map(f=>f.sha256+"  "+f.path+"\n").join("")));
    return {path,batch};
  });
}
function createOutput(emit){
  const bytes=new Uint8Array(MAX_OUTPUT),ranges=[];let size=0,truncated=false;
  return {
    get size(){return size},
    get truncated(){return truncated},
    lost(){if(!truncated){truncated=true;emit({kind:"output_lost"})}},
    write(chunk){
      const n=Math.min(chunk.byteLength,MAX_OUTPUT-size);
      if(n){const retained=Uint8Array.from(chunk.subarray(0,n));bytes.set(retained,size);size+=n;
        emit({kind:"output",data:retained})}
      if(n!==chunk.byteLength)this.lost();
    },
    range(pkg,start){ranges.push({package:pkg,start,end:size})},
    finish(){emit({kind:"done",raw:bytes.slice(0,size),ranges,truncated})}
  };
}

/** Trusted Worker-side implementation. No host execution. */
export async function runVerifiedGuest(command,{createKernel,checkSupport,readKernel,emit}){
  const output=createOutput(emit);
  let vm,starting=false,workspace=false,stopped=false;
  let code="GUEST_START", failed=false;
  let candidate,verified;
  try{
    check(command?.kind==="run","RESULT_INVALID","invalid internal dispatch");
    const {request,binding,manifest,chunks}=command;
    validateRequest(request,[binding]);
    candidate=await verifyBinding(manifest,binding);
    verified=await verifyArtifact(candidate,chunks);
    const m=candidate.manifest;
    const effective=await moduleDigest(candidate,request.edits);
    // Never permit a user edit without the fixed trusted parser tool. The
    // historical G3 candidate has no parser and remains a read-only input
    // for this increment. Editable v2 candidates must bind the new tool.
    const editTool=m.files.find(f=>f.path==="tool/editcheck"&&f.role==="tool");
    if(request.edits.length&&!editTool)fail("EDIT_CONSTRAINT","trusted edit checker unavailable");

    code="ARCHIVE_INCOMPATIBLE";
    for(const a of m.archives)
      check(archiveCompatible(verified.readFile(a.file)),"ARCHIVE_INCOMPATIBLE",a.import_path);
    code="TOOLCHAIN_MISMATCH";
    for(const tool of [m.toolchain.compiler_file,m.toolchain.linker_file,...(editTool?[editTool.path]:[])])
      check(elfArm64(verified.readFile(tool)),"TOOLCHAIN_MISMATCH",tool);
    const mount=Object.create(null);
    for(const f of verified.files)put(mount,"files/"+f.path,verified.readFile(f.path));
    const originalChecks=checksumMount(mount,verified.files,"base");
    const edits=new Map();
    for(const [i,e] of request.edits.entries()){
      const data=encoder.encode(e.source),path="edits/"+i+"/"+e.path.split("/").at(-1);
      put(mount,path,data);edits.set(e.path,{path,data,sha256:await sha256(data)});
    }
    const effectiveRows=verified.files.map(f=>{
      const replacement=edits.get(f.path);
      return replacement?{...f,bytes:replacement.data.length,sha256:replacement.sha256}:f;
    });
    const editedChecks=edits.size?checksumMount(mount,effectiveRows,"effective"):[];

    code="ARTIFACT_UNAVAILABLE";
    const kernel=await readKernel();
    check(kernel instanceof Uint8Array&&kernel.byteLength<=25*1024*1024,"ARTIFACT_SIZE","kernel");
    check(await sha256(kernel)===m.unkernel.kernel_sha256,"ARTIFACT_DIGEST","kernel");
    code="GUEST_START";
    const support=await checkSupport();check(support.ok,"GUEST_START","JSPI");
    emit({kind:"guest_starting"});starting=true;
    vm=await createKernel({kernel,memoryMiB:768,memoryFallbackMiB:[],cpus:1,worker:false,
      mounts:{[MOUNT]:{fs:mount,readOnly:true}}});
    const run=async(file,args,options={})=>vm.exec(file,args,{cwd:INPUT,env,maxBuffer:65536,...options});
    const bb=(args,options={})=>run("/bin/busybox",args,options);
    async function bbOK(args,err=code,options={}){
      const r=await bb(args,options);check(r.exitCode===0,err,args[0]);return r.stdout;
    }
    // /tmp exists before the private input is materialized.
    await bbOK(["mkdir","-p",INPUT,OUT],"GUEST_START",{cwd:"/tmp"});
    code="TOOLCHAIN_MISMATCH";
    check((await bbOK(["uname","-m"])).trim()==="aarch64","TOOLCHAIN_MISMATCH","architecture");
    const cpus=(await bbOK(["cat","/proc/cpuinfo"])).match(/^processor\s*:/gm)??[];
    check(cpus.length===1,"TOOLCHAIN_MISMATCH","CPU count");
    const denied=await bb(["touch",MOUNT+"/should-not-exist"]);
    check(denied.exitCode!==0,"FILE_DIGEST","input mount is not read-only");
    code="FILE_DIGEST";
    await bbOK(["cp","-R",MOUNT+"/files/.",INPUT]);
    async function readback(batches,failure){
      for(const {path,batch} of batches){
        const r=await bb(["sha256sum","-c",MOUNT+"/"+path]);
        const lines=r.stdout.trim().split(/\r?\n/);
        if(r.exitCode!==0||lines.length!==batch.length||!batch.every((f,i)=>lines[i]===f.path+": OK")){
          const wrong=batch.find((f,i)=>lines[i]!==f.path+": OK");
          fail(failure==="FILE_DIGEST"&&wrong?.role==="archive"?"ARCHIVE_DIGEST":failure,wrong?.path??path);
        }
      }
    }
    await readback(originalChecks,"FILE_DIGEST");
    code="TOOLCHAIN_MISMATCH";
    for(const [name,path] of [["compile",m.toolchain.compiler_file],["link",m.toolchain.linker_file],
          ...(edits.size?[["editcheck",editTool.path]]:[])]){
      await bbOK(["chmod","500",INPUT+"/"+path]);
      const version=await run(INPUT+"/"+path,["-V=full"]);
      check(version.exitCode===0&&(version.stdout.trim()===name+" version go1.27.4"
        ||version.stdout.trim().startsWith(name+" version go1.27.4 ")),"TOOLCHAIN_MISMATCH",name);
    }

    // The parser runs as a trusted fixed Guest tool, not as user code.
    // Arguments are fixed paths, package name and the intersection of
    // compiler import providers for every unit containing this source.
    for(const [path,e] of edits){
      code="EDIT_CONTENT";
      const from=MOUNT+"/"+e.path;
      const hash=(await bbOK(["sha256sum",from])).trim().split(/\s+/)[0];
      check(hash===e.sha256,"EDIT_CONTENT","replacement mount readback");
      const pkg=m.packages.find(p=>p.go_files.includes(path));
      check(pkg,"EDIT_CONSTRAINT","editable package");
      const units=m.compile_units.filter(u=>u.files.includes(path));
      check(units.length>0,"EDIT_CONSTRAINT","editable unit coverage");
      const allowed=units[0].imports.map(i=>i.import_path)
        .filter(name=>units.every(u=>u.imports.some(i=>i.import_path===name))).sort();
      const r=await run(INPUT+"/"+editTool.path,["check",MOUNT+"/files/"+path,from,pkg.name,...allowed]);
      if(r.exitCode!==0){
        const reported=r.stdout.trim();
        fail(["EDIT_CONSTRAINT","COMPILE_SYNTAX","IMPORT_UNBOUND"].includes(reported)?reported:"EDIT_CONTENT",
          "trusted edit checker");
      }
      check(r.stdout.trim()==="OK","EDIT_CONTENT","missing trusted edit verdict");
      await bbOK(["cp",from,INPUT+"/"+path]);
    }
    if(edits.size)await readback(editedChecks,"EDIT_CONTENT");
    emit({kind:"workspace",base_module_sha256:verified.baseModuleSha256,effective_module_sha256:effective});
    workspace=true;

    async function digest(path){
      const hash=(await bbOK(["sha256sum",path],"RESULT_INVALID")).trim().split(/\s+/)[0];
      const bytes=Number((await bbOK(["stat","-c","%s",path],"RESULT_INVALID")).trim());
      check(hex.test(hash)&&Number.isSafeInteger(bytes)&&bytes>0,"RESULT_INVALID","missing generated bytes");
      return hash;
    }
    async function stage(phase,id,file,args,cwd,generated){
      let proc;
      try{proc=await vm.spawn(file,args,{cwd,env,pty:false})}
      catch{emit({kind:"stage_end",phase,id,exit_code:null});return false}
      emit({kind:"stage_start",phase,id});const start=output.size;
      async function drain(stream){
        const reader=stream.getReader();
        try{for(;;){const {done,value}=await reader.read();if(done)break;output.write(value)}}
        catch{output.lost()}
        finally{reader.releaseLock()}
      }
      // Start both drains before closing stdin; no pipe backpressure deadlock.
      const out=drain(proc.stdout),err=drain(proc.stderr);
      try{const stdin=proc.stdin.getWriter();try{await stdin.close()}finally{stdin.releaseLock()}}
      catch{output.lost()}
      const [ended,stdout,stderr]=await Promise.allSettled([proc.ended,out,err]);
      if(stdout.status==="rejected"||stderr.status==="rejected")output.lost();
      let exit=null;
      if(ended.status==="fulfilled"){
        const end=ended.value;
        if(end.type==="exit"&&Number.isSafeInteger(end.code)&&end.code>=0)exit=end.code;
        else if(end.type==="signal")exit=-1;
      }
      if(phase==="test")output.range(id,start);
      let hash;
      if(exit===0&&generated){try{hash=await digest(generated)}catch{/* zero exit without artifact */}}
      emit({kind:"stage_end",phase,id,exit_code:exit,...(hash?{sha256:hash}:{})});
      return exit===0&&(!generated||Boolean(hash));
    }
    const units=new Map(m.compile_units.map(u=>[u.id,u]));
    const unitPath=async id=>OUT+"/"+await sha256(encoder.encode(id))+".a";
    for(const id of verified.order){
      const u=units.get(id),dest=await unitPath(id);
      if(!await stage("compile",id,INPUT+"/"+m.toolchain.compiler_file,
        ["-p",u.compiler_path,"-lang="+(u.kind==="testmain"?"go1.27":m.toolchain.language),
          "-complete","-pack","-importcfg",INPUT+"/"+u.importcfg,"-o",dest,...u.files.map(f=>INPUT+"/"+f)],
        INPUT,dest)){failed=true;break}
    }
    const binaryPath=async pkg=>OUT+"/"+await sha256(encoder.encode("test:"+pkg))+".test";
    if(!failed)for(const t of m.test_targets){
      const dest=await binaryPath(t.package);
      if(!await stage("link",t.package,INPUT+"/"+m.toolchain.linker_file,
        ["-importcfg",INPUT+"/"+t.linkcfg,"-buildmode=exe","-X","testing.testBinary=1","-o",dest,await unitPath(t.main_unit)],
        INPUT,dest)){failed=true;break}
    }
    if(!failed)for(const t of m.test_targets){
      const pkg=m.packages.find(p=>p.import_path===t.package);
      if(!await stage("test",t.package,await binaryPath(t.package),
        ["-test.v","-test.count=1","-test.timeout=0"],INPUT+"/"+pkg.dir,null)){failed=true;break}
    }
  }catch(error){
    // If the SDK never returned a Guest handle, no started Guest was
    // observed. Otherwise do not claim normal completion without stop().
    if(starting&&!vm)emit({kind:"guest_not_started"});
    if(workspace)emit({kind:"runtime_failure"});
    else emit({kind:"preflight_failure",code:error instanceof ContractError?error.code:code});
  }finally{
    if(vm){
      try{
        const ended=await vm.stop();
        stopped=ended.kind==="stopped"||(ended.kind==="halt"&&ended.code===0);
      }catch{/* explicit stop failure */}
      emit({kind:"guest_stop",state:stopped?"stopped":"failed"});
    }
    output.finish();
  }
}
