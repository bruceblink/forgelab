// Dedicated Worker entry for the unified verified Runner, not an alternate backend.
import {runVerifiedGuest} from "./verified-guest.mjs";
import entries from "./catalog.generated.mjs";
import {createAssetCatalog} from "./asset-catalog.mjs";

// Independently snapshot the same build-generated authority as the Host.
// Dispatch data cannot add, replace or relax any Registry entry.
const registry=createAssetCatalog(entries).registry;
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
  // Load SDK code only after the independently authorized input reaches the
  // trusted execution component's actual kernel/support checks.
  const url=new URL("/vendor/unkernel/web.mjs",self.location.origin).href;
  let sdk;
  const loadSDK=()=>sdk??=import(/* @vite-ignore */ url);
  await runVerifiedGuest(data,{registry,
    createKernel:async options=>(await loadSDK()).createKernel(options),
    checkSupport:async()=>(await loadSDK()).checkSupport(),
    readKernel,emit:msg=>self.postMessage(msg)});
};
