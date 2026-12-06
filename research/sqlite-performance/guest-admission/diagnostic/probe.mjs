import {createKernel,checkSupport} from "/sdk/web.mjs";
const sha=async b=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",b)),x=>x.toString(16).padStart(2,"0")).join("");
const report={scope:"developer-diagnostic-only",kernel_release:"v0.3.0-261129-61519ce",kernel_sha256:null,binary_sha256:null,guest_binary_sha256:null,exit_code:null,stdout:"",stderr:"",output_truncated:false,guest_stop:null,errors:[]};let vm;
try {
  const kernel=await (await fetch("/sdk/unkernel.wasm")).arrayBuffer();
  const bytes=await (await fetch("/fixture.test")).arrayBuffer();
  report.kernel_sha256=await sha(kernel); report.binary_sha256=await sha(bytes);
  if(report.kernel_sha256!=="041e9575851adc93bd7f3b99a7e5fb00cc94db88326bff521371262de22270e9")throw Error("kernel digest mismatch");
  const expected=(await (await fetch("/fixture.sha256")).text()).trim();
  if(report.binary_sha256!==expected)throw Error("fixture digest mismatch");
  const support=await checkSupport();report.support=support;
  if(!support.ok)throw Error("browser lacks required capabilities");
  vm=await createKernel({kernel:new Uint8Array(kernel),memoryMiB:768,memoryFallbackMiB:[],cpus:1,worker:false,mounts:{"/mnt/fixture":{fs:{"fixture.test":new Uint8Array(bytes)},readOnly:true}}});
  async function setup(args){const r=await vm.exec("/bin/busybox",args,{maxBuffer:4096});if(r.exitCode!==0)throw Error("setup failed: "+args[0]+" "+r.stderr);return r.stdout;}
  await setup(["cp","/mnt/fixture/fixture.test","/tmp/fixture.test"]);
  await setup(["chmod","500","/tmp/fixture.test"]);
  report.guest_binary_sha256=(await setup(["sha256sum","/tmp/fixture.test"])).trim().split(/\s+/)[0];
  if(report.guest_binary_sha256!==expected)throw Error("guest fixture digest mismatch");
  const p=await vm.spawn("/tmp/fixture.test",["-test.v","-test.count=1","-test.timeout=100s"],{pty:false,cwd:"/tmp",env:{LANG:"C",LC_ALL:"C",TZ:"UTC",GOMAXPROCS:"1",TMPDIR:"/tmp"}});
  const w=p.stdin.getWriter();try{await w.close();}finally{w.releaseLock();}
  let total=0;async function drain(stream){const r=stream.getReader();const d=new TextDecoder();let s="";try{while(true){const {done,value}=await r.read();if(done)break;const n=Math.min(value.byteLength,Math.max(0,65536-total));s+=d.decode(value.subarray(0,n),{stream:true});total+=n;if(n!==value.byteLength)report.output_truncated=true;}}finally{r.releaseLock();}return s+d.decode();}
  const [end,out,err]=await Promise.all([p.ended,drain(p.stdout),drain(p.stderr)]);report.end=end;report.exit_code=end.type==="exit"?end.code:null;report.stdout=out;report.stderr=err;
}catch(e){report.errors.push(String(e?.stack??e));}finally{if(vm)try{report.guest_stop=await vm.stop();}catch(e){report.errors.push("stop: "+String(e));}postMessage(report);}
