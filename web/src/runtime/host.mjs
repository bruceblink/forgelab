import {validate,emptyResult,fromGuest} from "./protocol.mjs";
/** Each run owns exactly one dedicated Worker. No nested workers in P0. */
export function runExperiment(request, emit, signal, createWorker = () =>
  new Worker(new URL("./guest.mjs", import.meta.url), {type:"module"}),
  onPhase = (_phase) => {}) {
  try { validate(request); } catch (e) {
    const event = {run_id:typeof request?.run_id === "string" ? request.run_id : "",state:"failed",message:e.message};
    emit(event); return Promise.resolve(event);
  }
  const base = {run_id:request.run_id,experiment:request.experiment,revision:request.revision};
  emit({...base,state:"queued"});
  return new Promise(resolve => {
    const start = performance.now();
    const deadline = start + request.timeout_ms;
    let worker, timer, finished = false;
    const cancel = () => finish("cancelled",emptyResult("cancelled"));
    function finish(state,result) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort",cancel);
      // Terminate is synchronous as an API call, not an OS-level join.
      // The worker reports normal completion only after vm.stop() resolves.
      if (worker) {
        worker.onmessage = worker.onerror = worker.onmessageerror = null;
        try { worker.terminate(); } catch {
          state = "failed"; result = {...result,reason:"cleanup_error"};
        }
      }
      const terminal = {...base,state,message:result.reason,
        result:{...result,duration_ms:Math.round(performance.now()-start)}};
      emit(terminal); resolve(terminal);
    }
    function interrupted() {
      if (signal?.aborted) { cancel(); return true; }
      if (performance.now() >= deadline) {
        finish("timeout",emptyResult("deadline_exceeded")); return true;
      }
      return false;
    }
    emit({...base,state:"running"});
    if (interrupted()) return;
    signal?.addEventListener("abort",cancel,{once:true});
    timer = setTimeout(() => {
      if (!interrupted()) finish("timeout",emptyResult("deadline_exceeded"));
    },request.timeout_ms);
    try {
      worker = createWorker();
      worker.onmessage = ({data}) => {
        if (finished || interrupted()) return;
        if (data?.kind === "progress" && data.phase === "guest_output") {
          // Not a contract state/terminal event. Only evidence that bytes arrived from the guest.
          try { onPhase(data.phase); } catch { finish("failed",emptyResult("process_error")); }
          return;
        }
        const result = data?.kind === "result" ? fromGuest(data.result) : emptyResult("process_error");
        finish(result.reason === "accepted" ? "succeeded":"failed",result);
      };
      const lost = () => {
        if (!finished && !interrupted()) finish("failed",emptyResult("process_error"));
      };
      worker.onerror = e => { e.preventDefault?.(); lost(); };
      worker.onmessageerror = lost;
      worker.postMessage(request);
    } catch {
      if (!interrupted()) finish("failed",emptyResult("start_error"));
    }
  });
}
