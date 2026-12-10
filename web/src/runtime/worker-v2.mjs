// Dedicated Worker entry for the unified verified Runner, not an alternate backend.
import {runVerifiedGuest} from "./verified-guest.mjs";
import {ContractError} from "../../../runner/contract/validation.mjs";

const MAX_KERNEL=25*1024*1024;
async function readKernel(){
  let response;
  try{response=await fetch("/vendor/unkernel/unkernel.wasm",{credentials:"same-origin",redirect:"error"})}
  catch{throw new ContractError("ARTIFACT_UNAVAILABLE","kernel")}
  if(!response.ok||!response.body)throw new ContractError("ARTIFACT_UNAVAILABLE","kernel");
  const reader=response.body.getReader(),parts=[];let size=0;
  try{
    for(;;){
      const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;
      if(size>MAX_KERNEL){void reader.cancel().catch(()=>{});throw new ContractError("ARTIFACT_SIZE","kernel")}
      parts.push(value);
    }
  }finally{reader.releaseLock()}
  const data=new Uint8Array(size);let offset=0;
  for(const part of parts){data.set(part,offset);offset+=part.byteLength}
  return data;
}
let started=false;
self.onmessage=async({data})=>{
  if(started)throw Error("duplicate internal run dispatch");
  started=true;
  const url=new URL("/vendor/unkernel/web.mjs",self.location.origin).href;
  const {createKernel,checkSupport}=await import(/* @vite-ignore */ url);
  await runVerifiedGuest(data,{createKernel,checkSupport,readKernel,emit:msg=>self.postMessage(msg)});
};
