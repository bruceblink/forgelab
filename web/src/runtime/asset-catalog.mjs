// Product asset loader for the sole verified Runner. The caller supplies a
// build-generated trusted catalog, never a user URL or network registry.
import {ContractError,sha256} from "../../../runner/contract/validation.mjs";

const hex=/^[a-f0-9]{64}$/;
const fail=(code,detail)=>{throw new ContractError(code,detail)};
const own=(x,k)=>Object.hasOwn(x,k);
const exact=(x,keys)=>x!==null&&typeof x==="object"&&!Array.isArray(x)&&
  Object.keys(x).length===keys.length&&keys.every(k=>own(x,k));
const key=(experiment,revision)=>JSON.stringify([experiment,revision]);
const safeSize=(n,cap)=>Number.isSafeInteger(n)&&n>=0&&n<=cap;
const manifestCap=262144,chunkCap=8388608,editorCap=65536;

function frozen(value){
  if(value&&typeof value==="object"){
    for(const v of Object.values(value))frozen(v);
    Object.freeze(value);
  }
  return value;
}

async function bounded(fetcher,path,cap,signal,missing,sizeError,expectedLength){
  if(!safeSize(cap,chunkCap))fail(sizeError,"invalid resource budget");
  let response;
  try{
    response=await fetcher(path,{credentials:"same-origin",redirect:"error",signal});
  }catch{fail(missing,"resource unavailable")}
  if(!response.ok||!response.body||response.redirected)fail(missing,"resource unavailable");
  const length=response.headers.get("content-length");
  if(length!==null&&(!/^[0-9]+$/.test(length)||Number(length)>cap)){
    void response.body.cancel().catch(()=>{});fail(sizeError,"response size");
  }
  const reader=response.body.getReader(),bytes=new Uint8Array(cap);
  let used=0;
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      if(!(value instanceof Uint8Array)||value.byteLength>cap-used){
        void reader.cancel().catch(()=>{});fail(sizeError,"response size");
      }
      bytes.set(value,used);used+=value.byteLength;
    }
  }catch(error){
    if(error instanceof ContractError)throw error;
    fail(missing,"resource stream lost");
  }finally{reader.releaseLock()}
  if(expectedLength!==undefined&&used!==expectedLength)fail(sizeError,"response length mismatch");
  return bytes.slice(0,used);
}

/**
 * Each compiled catalog entry contains the existing Registry binding plus
 * optional editor presentation assets. The latter are not execution authority.
 * Paths are derived solely from the pinned manifest digest.
 */
export function createAssetCatalog(entries,{fetcher=(...args)=>fetch(...args)}={}){
  const snapshot=frozen(structuredClone(entries)),lookup=new Map();
  if(!Array.isArray(snapshot))throw Error("invalid compiled catalog");
  for(const entry of snapshot){
    if(!exact(entry,["binding","editor"])||!entry.binding||
        typeof entry.binding.experiment!=="string"||typeof entry.binding.revision!=="string"||
        !hex.test(entry.binding.manifest_sha256))throw Error("invalid compiled binding");
    const b=entry.binding,id=key(b.experiment,b.revision);
    if(lookup.has(id))throw Error("duplicate compiled identity");
    if(entry.editor!==null){
      const e=entry.editor;
      if(!exact(e,["path","starter","solution"])||!Array.isArray(b.editable_files)||
          !b.editable_files.includes(e.path))throw Error("invalid editor binding");
      for(const desc of [e.starter,e.solution]){
        if(!exact(desc,["bytes","sha256"])||!safeSize(desc.bytes,editorCap)||
          !hex.test(desc.sha256))throw Error("invalid editor identity");
      }
    }
    lookup.set(id,entry);
  }
  const resolve=(b)=>{
    const e=lookup.get(key(b?.experiment,b?.revision));
    if(!e||e.binding.manifest_sha256!==b?.manifest_sha256)
      fail("MANIFEST_DIGEST","unknown compiled binding");
    return e;
  };
  const base=e=>"/runner-v2/"+e.binding.manifest_sha256+"/";
  return Object.freeze({
    registry:Object.freeze(snapshot.map(e=>e.binding)),
    async readManifest(binding,signal){
      return bounded(fetcher,base(resolve(binding))+"manifest.json",manifestCap,signal,
        "MANIFEST_UNAVAILABLE","MANIFEST_SIZE");
    },
    async readChunks(binding,manifest,signal){
      const e=resolve(binding),b=e.binding;
      if(manifest?.experiment!==b.experiment||manifest?.revision!==b.revision)
        fail("BINDING_MISMATCH","artifact identity");
      const chunks=manifest?.artifact?.chunks;
      if(!Array.isArray(chunks)||chunks.length<1||chunks.length>12||
          !Number.isSafeInteger(manifest.artifact.bytes)||manifest.artifact.bytes<1||
          manifest.artifact.bytes>96*1024*1024)
        fail("ARTIFACT_SIZE","invalid chunk collection");
      let total=0;
      for(const [i,c] of chunks.entries()){
        if(c.index!==i||!safeSize(c.bytes,chunkCap)||c.bytes===0||
            !hex.test(c.sha256))fail("ARTIFACT_SIZE","invalid chunk descriptor");
        total+=c.bytes;
      }
      if(total!==manifest.artifact.bytes)fail("ARTIFACT_SIZE","chunk total");
      const result=[];
      for(const c of chunks){
        const path=base(e)+"part-"+String(c.index).padStart(2,"0")+".bin";
        result.push({index:c.index,data:await bounded(fetcher,path,c.bytes,signal,
          "ARTIFACT_UNAVAILABLE","ARTIFACT_SIZE",c.bytes)});
      }
      // Existing Host verifier remains responsible for all artifact digests,
      // canonical Manifest identity and graph/recipe verification.
      return result;
    },
    async readEditor(binding,name,signal){
      const e=resolve(binding);
      if(!e.editor||!["starter","solution"].includes(name))
        fail("EDIT_PATH","editor asset is not registered");
      const d=e.editor[name];
      const bytes=await bounded(fetcher,base(e)+name+".go.txt",d.bytes,signal,
        "EDIT_CONTENT","EDIT_CONTENT",d.bytes);
      if(await sha256(bytes)!==d.sha256)fail("EDIT_CONTENT","editor digest mismatch");
      try{
        // ignoreBOM preserves a leading BOM in the original UTF-8 source.
        return {path:e.editor.path,source:new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(bytes)};
      }catch{fail("EDIT_CONTENT","invalid UTF-8")}
    }
  });
}
