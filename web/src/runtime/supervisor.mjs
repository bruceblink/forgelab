// G4: Host Supervisor core for the sole Runner v2 migration.
// Not yet connected to the legacy UI. No old request translation or fallback.
import {
  ContractError, validateRequest, errorFor, verifyBinding, verifyArtifact,
  moduleDigest, deriveTestEvidence, validateEventShape, validateRegisteredResult
} from "../../../runner/contract/validation.mjs";

const MAX_OUTPUT = 65536;
const hex = /^[a-f0-9]{64}$/;
const own = (o,k) => Object.hasOwn(o,k);
const exact = (o, keys) => o !== null && typeof o === "object" && !Array.isArray(o)
  && Object.keys(o).length === keys.length && keys.every(k => own(o,k));
const ensure = (ok, message) => { if (!ok) throw new ContractError("RESULT_INVALID",message); };
const observedExit = n => Number.isSafeInteger(n) && n >= -1;
const copy = structuredClone;
const terminalCodes = new Set([
  "MANIFEST_UNAVAILABLE","MANIFEST_SIZE","MANIFEST_ENCODING","JSON_SYNTAX","DUPLICATE_KEY","INVALID_NUMBER",
  "SCHEMA","PATH","DUPLICATE_ID","LIMIT","MANIFEST_DIGEST","BINDING_MISMATCH","PROVENANCE_MISMATCH",
  "ARTIFACT_UNAVAILABLE","ARTIFACT_SIZE","ARTIFACT_DIGEST","ARCHIVE_LAYOUT","FILE_MISSING","EXPANDED_LIMIT",
  "FILE_DIGEST","ARCHIVE_MISSING","ARCHIVE_DIGEST","ARCHIVE_INCOMPATIBLE","IMPORT_UNBOUND","CYCLE",
  "LINK_IDENTITY_CONFLICT","RECIPE_MISMATCH","TOOLCHAIN_MISMATCH","GUEST_START",
  "EDIT_CONTENT","EDIT_CONSTRAINT","EDIT_EXPANDED_LIMIT","COMPILE_SYNTAX",
  "COMPILE_START","COMPILE_EXIT","COMPILE_ARTIFACT","LINK_START","LINK_EXIT","LINK_ARTIFACT",
  "TEST_START","TEST_EXIT","TEST_SIGNAL","TEST_RESULT_LOST","WORKER_LOST","RESULT_INVALID",
  "CHECK_EVIDENCE","OUTPUT_TRUNCATED","ABORTED","DEADLINE","GUEST_STOP","WORKER_TERMINATE"
]);
const preflightCodes = new Set([
  "PROVENANCE_MISMATCH","ARTIFACT_UNAVAILABLE","ARTIFACT_SIZE","ARTIFACT_DIGEST","ARCHIVE_LAYOUT",
  "FILE_MISSING","EXPANDED_LIMIT","FILE_DIGEST","ARCHIVE_MISSING","ARCHIVE_DIGEST","ARCHIVE_INCOMPATIBLE",
  "IMPORT_UNBOUND","CYCLE","LINK_IDENTITY_CONFLICT","RECIPE_MISMATCH","TOOLCHAIN_MISMATCH",
  "GUEST_START","EDIT_CONTENT","EDIT_CONSTRAINT","EDIT_EXPANDED_LIMIT","COMPILE_SYNTAX","WORKER_LOST", "RESULT_INVALID"
]);

function errorCode(error, fallback) {
  return error instanceof ContractError && terminalCodes.has(error.code) ? error.code : fallback;
}
function requestIdentity(req) {
  // Invalid request identities still have to satisfy the event schema.
  // Do not echo unpaired UTF-16 surrogates or repair them into another ID.
  const scalar = v => typeof v === "string" && v.isWellFormed() ? v : "";
  return {contract_version:2,run_id:scalar(req?.run_id),experiment:scalar(req?.experiment),
          revision:scalar(req?.revision)};
}
function initialResult(binding) {
  return {
    reason:"process_error", duration_ms:0, exit_code:null, toolchain_verified:false,
    compile_units:binding.units.map(id=>({id,state:"not_run",exit_code:null})),
    test_binaries:binding.targets.map(p=>({package:p,link_state:"not_run",link_exit_code:null,
      test_state:"not_run",test_exit_code:null})),
    checks:binding.checks.map(name=>({name,state:"not_run"})),
    cleanup:{guest_stop:"not_started",worker_terminate:"not_created"},
    output:"",output_truncated:false,
    resource_measurements:{guest_memory_budget_mib:768,cpus:1,output_bytes:0,peak_guest_memory_bytes:null}
  };
}
function errorResult(result, code) {
  const {state,reason,failure_phase,error_code}=errorFor(code);
  Object.assign(result,{reason,failure_phase,error_code});
  return state;
}
function provenance(candidate) {
  const m=candidate.manifest;
  const {provenance_file,...source}=m.source;
  const {compiler_file,linker_file,...toolchain}=m.toolchain;
  return {manifest_sha256:candidate.manifestSha256,module_path:m.module_path,source,toolchain,unkernel:m.unkernel};
}

/**
 * The loader and Worker factory are trusted application wiring, never user
 * request fields. The registry is captured at construction and not fetched
 * from a user-selected URL. The host independently verifies the complete
 * retained input before sending bytes to the one Worker.
 *
 * readManifest(binding, signal): Promise<Uint8Array>
 * readChunks(binding, manifest, signal): Promise<Array<{index,data}>>
 * createWorker(): Worker
 *
 * Internal transport is evidence, not a public execution protocol:
 * start/stop, verified workspace, ordered stage start/end, bounded raw bytes,
 * and one done marker. The host, not the Worker, chooses the public outcome.
 */
export function createSupervisor({
  registry,readManifest,readChunks,createWorker,
  now=()=>performance.now(),setTimer=(fn,ms)=>setTimeout(fn,ms),clearTimer=id=>clearTimeout(id)
}) {
  const bindings=copy(registry);
  ensure(Array.isArray(bindings),"trusted registry");
  const identities=new Set();
  for(const b of bindings){
    ensure(typeof b.experiment==="string"&&typeof b.revision==="string","registry identity");
    const id=JSON.stringify([b.experiment,b.revision]);
    ensure(!identities.has(id),"duplicate registry identity");identities.add(id);
  }
  let active=false;
  return Object.freeze({
    get active(){return active;},
    /**
     * @param {object} request
     * @param {(event: any) => void} [emit]
     * @param {AbortSignal} [signal]
     * @param {(phase: string) => void} [onPhase]
     */
    run(request, emit=()=>{}, signal, onPhase=()=>{}) {
      let req,binding;
      const send=e=>{try{emit(e)}catch{/* a UI callback cannot prevent cleanup */}};
      try {
        req=copy(request);
        binding=validateRequest(req,bindings,active);
      } catch(error) {
        const code=error instanceof ContractError ? error.code : "REQUEST_SCHEMA";
        let mapping;
        try{mapping=errorFor(code)}catch{mapping=errorFor("REQUEST_SCHEMA")}
        if(mapping.reason!=="request_error")mapping=errorFor("REQUEST_SCHEMA");
        const e={...requestIdentity(request),state:"failed",message:mapping.error_code,
          error:{reason:mapping.reason,error_code:mapping.error_code}};
        validateEventShape(e);send(e);return Promise.resolve(e);
      }
      active=true;
      const base=requestIdentity(req);
      let start,deadline;
      const loaderAbort=new AbortController();
      let worker,timer,candidate=null,admitted=false,commandSent=false,locked=false,validating=false;
      let expectedEffective=null,artifact=null,workerDone=false;
      let verification=null;
      let result=initialResult(binding), raw=new Uint8Array(MAX_OUTPUT),size=0,truncated=false,ranges=[];
      let schedule=[],cursor=0,inflight=null,hardError=null;
      let resolveRun;
      const pending=new Promise(resolve=>{resolveRun=resolve});
      const lifecycle=(state,message=state)=>send({...base,state,message});
      const phase=p=>{try{onPhase(p)}catch{/* UI cannot alter execution */}};
      const due=()=>signal?.aborted?"ABORTED":now()>=deadline?"DEADLINE":null;

      // Always copy before asynchronous validation. Only this supervisor owns
      // the terminal latch and the actual Worker. The worker cannot assert
      // accepted, cancelled, timed out or terminated.
      function snapshot(code) {
        const r=copy(result);
        const obs={raw:raw.slice(0,size),ranges:copy(ranges),truncated};
        if(inflight?.phase==="test")
          obs.ranges.push({package:inflight.id,start:inflight.offset,end:size});
        r.output=new TextDecoder("utf-8",{ignoreBOM:true}).decode(obs.raw);
        r.output_truncated=obs.truncated;
        r.resource_measurements.output_bytes=obs.raw.byteLength;
        r.duration_ms=Math.max(0,Math.round(now()-start));
        const evidence=deriveTestEvidence(binding,r.test_binaries,obs.raw,obs.ranges);
        r.checks=evidence.checks;
        r.cleanup.worker_terminate=worker?"called":"not_created";
        let state;
        if(code)state=errorResult(r,code);
        else if(truncated||!evidence.complete)state=errorResult(r,truncated?"OUTPUT_TRUNCATED":"CHECK_EVIDENCE");
        else {r.reason="accepted";state="succeeded";}
        if(r.cleanup.guest_stop==="failed"){
          r.cause_reason=r.reason;state=errorResult(r,"GUEST_STOP");
        }
        return {event:{...base,state,message:r.error_code??r.reason,result:r},observation:obs};
      }

      function conservative(code) {
        // For contradictory internal evidence only: retain independently
        // verified input identity and actual cleanup facts, not untrusted
        // process rows or forged output ranges.
        const r=initialResult(binding);
        if(candidate)Object.assign(r,provenance(candidate));
        if(artifact)Object.assign(r,{artifact_sha256:artifact.artifactSha256,
          base_module_sha256:artifact.baseModuleSha256});
        r.cleanup.guest_stop=result.cleanup.guest_stop;
        r.cleanup.worker_terminate=worker?"called":"not_created";
        r.duration_ms=Math.max(0,Math.round(now()-start));
        let state=errorResult(r,code);
        if(r.cleanup.guest_stop==="failed"){r.cause_reason=r.reason;state=errorResult(r,"GUEST_STOP")}
        return {event:{...base,state,message:r.error_code,result:r},
          observation:{raw:new Uint8Array(),ranges:[],truncated:false}};
      }

      function detach() {
        if(timer!==undefined)clearTimer(timer);
        signal?.removeEventListener("abort",onAbort);
        loaderAbort.abort();
        if(worker)worker.onmessage=worker.onerror=worker.onmessageerror=null;
      }
      function publishTerminal(event) {
        // Host monotonic elapsed time includes all cleanup and validation
        // before publication, not just the earlier terminal decision.
        event.result.duration_ms=Math.max(0,Math.round(now()-start));
        validateEventShape(event);
        active=false;send(event);resolveRun(event);
      }
      async function commit(prepared) {
        if(locked)return;
        // The caller has already applied the cancel/deadline priority.
        locked=true;
        detach();
        const {event,observation}=prepared;
        if(worker){
          try{worker.terminate()}
          catch{
            const r=event.result;
            if(r.reason!=="cleanup_error")r.cause_reason=r.reason;
            r.cleanup.worker_terminate="failed";
            event.state=errorResult(r,"WORKER_TERMINATE");event.message=r.error_code;
          }
        }
        // When cancellation or deadline latches during host verification,
        // keep the admission slot until its actual native decoder shutdown.
        // Network loaders remain abortable by loaderAbort; a caller-supplied
        // noncooperative loader must not hold terminal delivery forever.
        if(verification)await verification.catch(()=>{});
        try {
          // Validate the actual cleanup outcome, not the predicted API call.
          await validateRegisteredResult(event,req,binding,candidate,observation);
        } catch {
          // Last-resort closed failure. Preserve actual cleanup status and
          // independent provenance while discarding contradictory evidence.
          const fallback=conservative("RESULT_INVALID");
          const r=fallback.event.result;
          if(event.result.cleanup.worker_terminate==="failed"){
            if(r.reason!=="cleanup_error")r.cause_reason=r.reason;
            r.cleanup.worker_terminate="failed";
            fallback.event.state=errorResult(r,"WORKER_TERMINATE");
            fallback.event.message=r.error_code;
          }
          publishTerminal(fallback.event);return;
        }
        publishTerminal(event);
      }
      function force(code) {
        if(locked)return;
        let p;
        try{p=snapshot(code)}catch{p=conservative(code)}
        void commit(p);
      }
      function interrupted() {
        if(locked)return true;
        const code=due();if(code){force(code);return true}return false;
      }
      function onAbort(){if(!locked)force("ABORTED")}
      function onDeadline(){
        if(locked||interrupted())return;
        // Browser timers can wake early; do not claim a deadline not observed.
        timer=setTimer(onDeadline,Math.max(0,deadline-now()));
      }
      async function finish(code) {
        if(interrupted()||validating)return;
        validating=true;
        let p;
        try{
          p=snapshot(code);
          await validateRegisteredResult(p.event,req,binding,candidate,p.observation);
        }catch{
          p=conservative("RESULT_INVALID");
        }
        if(interrupted())return;
        await commit(p);
      }

      function stepRow(step) {
        return step.phase==="compile" ? result.compile_units.find(u=>u.id===step.id)
          : result.test_binaries.find(t=>t.package===step.id);
      }
      function setStep(step,state,exit,hash) {
        const row=stepRow(step);
        ensure(row,"unknown stage identity");
        if(step.phase==="compile"){row.state=state;row.exit_code=exit}
        else if(step.phase==="link"){row.link_state=state;row.link_exit_code=exit}
        else {row.test_state=state;row.test_exit_code=exit;if(exit!==null)result.exit_code=exit}
        if(hash!==undefined)row.sha256=hash;
      }
      function nextStep(msg) {
        const step=schedule[cursor];
        ensure(admitted&&result.toolchain_verified&&own(result,"effective_module_sha256")
          &&!hardError&&step&&msg.phase===step.phase&&msg.id===step.id,"unexpected stage order");
        return step;
      }
      function append(bytes) {
        ensure(bytes instanceof Uint8Array&&bytes.byteLength<=MAX_OUTPUT,"raw output message");
        const n=Math.min(bytes.byteLength,MAX_OUTPUT-size);
        raw.set(bytes.subarray(0,n),size);size+=n;
        if(n!==bytes.byteLength)truncated=true;
      }
      function stageFailureCode(step,exit,hash,started) {
        if(step.phase==="test"){
          if(!started)return "TEST_START";
          if(exit===null)return "TEST_RESULT_LOST";
          return exit===-1?"TEST_SIGNAL":"TEST_EXIT";
        }
        const prefix=step.phase==="compile"?"COMPILE":"LINK";
        if(!started)return prefix+"_START";
        if(exit===null)return "WORKER_LOST";
        if(exit!==0)return prefix+"_EXIT";
        if(!hash)return prefix+"_ARTIFACT";
        return null;
      }
      function message(msg) {
        ensure(msg&&typeof msg==="object"&&!Array.isArray(msg)&&commandSent&&!workerDone,
          "unexpected worker message");
        // Once a hard error is observed, only stop evidence and done are
        // legal. Do not accept additional stage or output assertions.
        if(hardError)ensure(["guest_stop","done"].includes(msg.kind),"message after hard failure");
        switch(msg.kind){
          case "guest_starting":
            ensure(exact(msg,["kind"])&&result.cleanup.guest_stop==="not_started"&&!result.toolchain_verified,
              "duplicate guest start");
            result.cleanup.guest_stop="unconfirmed";phase("guest_starting");break;
          case "guest_not_started":
            ensure(exact(msg,["kind"])&&result.cleanup.guest_stop==="unconfirmed"&&!result.toolchain_verified&&cursor===0,
              "invalid guest start failure");
            result.cleanup.guest_stop="not_started";break;
          case "workspace":
            ensure(exact(msg,["kind","base_module_sha256","effective_module_sha256"])&&
              admitted&&result.cleanup.guest_stop==="unconfirmed"&&!result.toolchain_verified&&
              msg.base_module_sha256===artifact.baseModuleSha256&&msg.effective_module_sha256===expectedEffective,
              "workspace digest/identity");
            result.toolchain_verified=true;result.effective_module_sha256=expectedEffective;
            phase("workspace_verified");break;
          case "stage_start":{
            ensure(exact(msg,["kind","phase","id"])&&!inflight&&result.cleanup.guest_stop==="unconfirmed","stage start");
            const step=nextStep(msg);
            inflight={...step,offset:size};setStep(step,"interrupted",null);
            phase(step.phase);break;
          }
          case "output":
            ensure(exact(msg,["kind","data"])&&inflight,"output outside process");
            append(msg.data);break;
          case "output_lost":
            ensure(exact(msg,["kind"])&&inflight,"output loss outside process");
            truncated=true;break;
          case "stage_end":{
            const withHash=own(msg,"sha256");
            ensure(exact(msg,["kind","phase","id","exit_code",...(withHash?["sha256"]:[])])
              &&(msg.exit_code===null||observedExit(msg.exit_code))
              &&(!withHash||typeof msg.sha256==="string"&&hex.test(msg.sha256)),"stage exit fields");
            const step=nextStep(msg);
            ensure(result.cleanup.guest_stop==="unconfirmed","stage end after Guest stop");
            const started=Boolean(inflight);
            ensure(!started||(inflight.phase===step.phase&&inflight.id===step.id),"stage exit identity");
            ensure(started||msg.exit_code===null,"exit without observed start");
            ensure(!withHash||(started&&step.phase!=="test"&&msg.exit_code===0),"invalid stage artifact");
            if(started&&step.phase==="test")ranges.push({package:step.id,start:inflight.offset,end:size});
            let code;
            if(started&&step.phase==="test"&&msg.exit_code===0)code=null;
            else code=stageFailureCode(step,msg.exit_code,withHash,started);
            setStep(step,code?(started&&msg.exit_code===null?"interrupted":"failed"):step.phase==="compile"?"compiled":step.phase==="link"?"linked":"passed",
              msg.exit_code,withHash?msg.sha256:undefined);
            inflight=null;
            if(code)hardError=code;else cursor++;
            break;
          }
          case "preflight_failure":
            ensure(exact(msg,["kind","code"])&&preflightCodes.has(msg.code)&&!result.toolchain_verified&&
              cursor===0&&!inflight,"invalid preflight failure");
            hardError=msg.code;break;
          case "runtime_failure":
            ensure(exact(msg,["kind"])&&result.toolchain_verified&&!inflight,"invalid runtime failure");
            hardError="WORKER_LOST";break;
          case "guest_stop":
            ensure(exact(msg,["kind","state"])&&["stopped","failed"].includes(msg.state)&&
              result.cleanup.guest_stop==="unconfirmed"&&!inflight,"invalid Guest stop evidence");
            result.cleanup.guest_stop=msg.state;break;
          case "done":{
            ensure(exact(msg,["kind","raw","ranges","truncated"])&&!inflight&&
              msg.raw instanceof Uint8Array&&msg.raw.byteLength===size&&
              msg.raw.every((b,i)=>b===raw[i])&&Array.isArray(msg.ranges)&&msg.ranges.length===ranges.length&&
              msg.ranges.every((r,i)=>exact(r,["package","start","end"])&&r.package===ranges[i].package&&
                r.start===ranges[i].start&&r.end===ranges[i].end)&&
              msg.truncated===truncated,"contradictory final raw evidence");
            ensure(hardError!==null||cursor===schedule.length&&admitted&&result.toolchain_verified,
              "incomplete hard stages");
            ensure(result.cleanup.guest_stop!=="unconfirmed","Guest cleanup not observed");
            workerDone=true;void finish(hardError);break;
          }
          default:throw new ContractError("RESULT_INVALID","unknown worker message");
        }
      }

      async function prepare() {
        try{
          if(interrupted()||validating)return;
          // Create exactly one Worker per admitted run, even if input fails.
          const created=createWorker();
          ensure(created&&typeof created.postMessage==="function"&&typeof created.terminate==="function","invalid Worker factory");
          worker=created;
          worker.onmessage=({data})=>{
            if(interrupted())return;
            if(validating){if(workerDone)force("RESULT_INVALID");return}
            try{message(data)}catch{void finish("RESULT_INVALID")}
          };
          const lost=()=>{if(!interrupted()){if(validating)force("WORKER_LOST");else void finish("WORKER_LOST")}};
          worker.onerror=e=>{e.preventDefault?.();lost()};
          worker.onmessageerror=lost;
        }catch{if(!interrupted())void finish("GUEST_START");return}
        try{
          phase("loading_manifest");
          let manifestRaw;
          try{manifestRaw=await readManifest(copy(binding),loaderAbort.signal)}
          catch(e){throw new ContractError(errorCode(e,"MANIFEST_UNAVAILABLE"))}
          if(interrupted()||validating)return;
          if(!(manifestRaw instanceof Uint8Array))throw new ContractError("MANIFEST_UNAVAILABLE");
          manifestRaw=Uint8Array.from(manifestRaw);
          const checked=await verifyBinding(manifestRaw,binding);
          if(interrupted()||validating)return;
          candidate=checked;Object.assign(result,provenance(checked));
          phase("loading_artifact");
          let chunks;
          try{chunks=await readChunks(copy(binding),candidate.manifest,loaderAbort.signal)}
          catch(e){throw new ContractError(errorCode(e,"ARTIFACT_UNAVAILABLE"))}
          if(interrupted()||validating)return;
          // Snapshot loader-owned buffers; never detach mutable caller storage.
          if(!Array.isArray(chunks))throw new ContractError("ARTIFACT_UNAVAILABLE");
          const snapshotChunks=chunks.map(c=>({index:c.index,data:c.data instanceof Uint8Array?Uint8Array.from(c.data):c.data}));
          if(interrupted()||validating)return;
          let v;
          verification=verifyArtifact(candidate,snapshotChunks,{signal:loaderAbort.signal});
          try{v=await verification}finally{verification=null}
          if(interrupted()||validating)return;
          artifact={artifactSha256:v.artifactSha256,baseModuleSha256:v.baseModuleSha256,order:[...v.order]};
          Object.assign(result,{artifact_sha256:v.artifactSha256,base_module_sha256:v.baseModuleSha256});
          expectedEffective=await moduleDigest(candidate,req.edits);
          if(interrupted()||validating)return;
          schedule=[...v.order.map(id=>({phase:"compile",id})),
            ...binding.targets.map(id=>({phase:"link",id})),...binding.targets.map(id=>({phase:"test",id}))];
          admitted=true;commandSent=true;
          worker.postMessage({kind:"run",request:copy(req),binding:copy(binding),
            manifest:manifestRaw,chunks:snapshotChunks},
            [manifestRaw.buffer,...snapshotChunks.map(c=>c.data.buffer)]);
        }catch(e){if(!interrupted())void finish(errorCode(e,commandSent?"WORKER_LOST":"RESULT_INVALID"))}
      }

      lifecycle("queued");
      start=now();deadline=start+req.timeout_ms;
      lifecycle("running");
      if(interrupted())return pending;
      signal?.addEventListener("abort",onAbort,{once:true});
      timer=setTimer(onDeadline,Math.max(0,deadline-now()));
      if(!interrupted())void prepare();
      return pending;
    }
  });
}
