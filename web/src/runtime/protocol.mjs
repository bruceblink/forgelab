// Browser adaptation of runner/contract/v1; no arbitrary commands.
export const ID = "go-errgroup-cancellation";
export const REVISION = "v1";
export const GO_VERSION = "go1.27.4";
export const RELEASE = "v0.3.0-261129-61519ce";
export const KERNEL_SHA256 = "041e9575851adc93bd7f3b99a7e5fb00cc94db88326bff521371262de22270e9";
export const MAX_OUTPUT = 64 * 1024;
export const CHECKS = Object.freeze(["TestCancellationPropagates","TestFirstErrorReturned","TestAllWorkersExit","TestParentCancellation","TestSuccess"]);
export const MAX_MODULE_FILES = 128;
export const MAX_MODULE_BYTES = 512 * 1024;
export function validate(request) {
  const keys = ["run_id","experiment","revision","timeout_ms"];
  if (!request || typeof request !== "object" || Array.isArray(request) ||
      Object.keys(request).length !== keys.length || !keys.every(k => Object.hasOwn(request,k)) ||
      typeof request.run_id !== "string" || !request.run_id.trim() ||
      new TextEncoder().encode(request.run_id).length > 128 ||
      request.experiment !== ID || request.revision !== REVISION ||
      !Number.isInteger(request.timeout_ms) || request.timeout_ms < 1000 || request.timeout_ms > 120000)
    throw new Error("invalid fixed experiment request");
  return request;
}
export function validateSource(source) {
  if(typeof source!=="string" || !source.trim() || new TextEncoder().encode(source).byteLength>64*1024)
    throw Error("invalid editable source (max 64 KiB)");
  return source;
}
// Editable runs may provide a complete, deterministic module instead of a
// single source snippet. Paths are relative to the module root and are copied
// into the isolated Guest before compilation.
export function validateModule(module) {
  if (!module || typeof module !== "object" || Array.isArray(module) ||
      Object.keys(module).length !== 2 || typeof module.module_path !== "string" ||
      !/^github\.com\/bruceblink\/forgelab\/experiments\/[a-z0-9-]+$/.test(module.module_path) ||
      !Array.isArray(module.files) || module.files.length < 1 || module.files.length > MAX_MODULE_FILES)
    throw Error("invalid Go module");
  const seen = new Set(); let bytes = 0;
  for (const file of module.files) {
    if (!file || typeof file !== "object" || Object.keys(file).length !== 2 ||
        typeof file.path !== "string" || typeof file.content !== "string" ||
        !/^[a-zA-Z0-9._/-]+\.go$/.test(file.path) || file.path.startsWith("/") ||
        file.path.split("/").some(p => p === ".." || p === "")) throw Error("invalid Go module file");
    if (seen.has(file.path)) throw Error("duplicate Go module file");
    seen.add(file.path); bytes += new TextEncoder().encode(file.content).byteLength;
  }
  if (bytes > MAX_MODULE_BYTES) throw Error("Go module exceeds 512 KiB");
  return module;
}
export function parseChecks(output) {
  const records = new Map(CHECKS.map(name => [name, []]));
  for (const line of output.split(/\r?\n/)) {
    const m = /^--- (PASS|FAIL|SKIP): (Test[A-Za-z0-9_]+) \([^)]*\)$/.exec(line);
    if (m && records.has(m[2])) records.get(m[2]).push(m[1]);
  }
  return CHECKS.map(name => {
    const found = records.get(name);
    return {name,state: found.length > 1 ? "invalid" : !found.length ? "not_run" :
      ({PASS:"passed",FAIL:"failed",SKIP:"skipped"})[found[0]]};
  });
}
export function emptyResult(reason) {
  return {reason,duration_ms:0,exit_code:null,checks:parseChecks(""),output:"",output_truncated:false};
}
export function fromGuest(g) {
  if (!g || typeof g.output !== "string" || typeof g.output_truncated !== "boolean" ||
      !(g.exit_code === null || Number.isInteger(g.exit_code)) ||
      (g.artifact_sha256 !== undefined && !/^[a-f0-9]{64}$/.test(g.artifact_sha256)) ||
      (g.source_sha256 !== undefined && !/^[a-f0-9]{64}$/.test(g.source_sha256)) ||
      (g.module_manifest_sha256 !== undefined && !/^[a-f0-9]{64}$/.test(g.module_manifest_sha256)) ||
      (g.package_artifact_sha256 !== undefined && !/^[a-f0-9]{64}$/.test(g.package_artifact_sha256)) ||
      (g.test_binary_sha256 !== undefined && !/^[a-f0-9]{64}$/.test(g.test_binary_sha256)) ||
      typeof g.reason !== "string") return emptyResult("process_error");
  if (new TextEncoder().encode(g.output).length > MAX_OUTPUT * 3)
    return {...emptyResult("incomplete_acceptance"),output_truncated:true};
  const checks = parseChecks(g.output);
  let reason = g.reason;
  if (reason === "executed") {
    reason = !g.artifact_sha256 ? "artifact_error" : g.exit_code !== 0 ? "process_error" :
      g.output_truncated || !checks.every(c => c.state === "passed") ? "incomplete_acceptance" : "accepted";
  } else if (!["artifact_error","start_error","compile_error","process_error","incomplete_acceptance","cleanup_error"].includes(reason)) {
    reason = "process_error";
  }
  return {...emptyResult(reason),exit_code:g.exit_code,checks,output:g.output,
    output_truncated:g.output_truncated,...(g.artifact_sha256 ? {artifact_sha256:g.artifact_sha256}: {}),...(g.source_sha256?{source_sha256:g.source_sha256}:{}),
    ...(g.module_manifest_sha256?{module_manifest_sha256:g.module_manifest_sha256}:{}),
    ...(g.package_artifact_sha256?{package_artifact_sha256:g.package_artifact_sha256}:{}),
    ...(g.test_binary_sha256?{test_binary_sha256:g.test_binary_sha256}: {})};
}
// Preserve the first 64 KiB of merged raw bytes; drain both pipes even when capped.
export class BoundedOutput {
  #bytes = new Uint8Array(MAX_OUTPUT);
  #size = 0;
  truncated = false;
  write(chunk) {
    const n = Math.min(chunk.byteLength,MAX_OUTPUT-this.#size);
    this.#bytes.set(chunk.subarray(0,n),this.#size);
    this.#size += n;
    if (n < chunk.byteLength) this.truncated = true;
  }
  text() { return new TextDecoder().decode(this.#bytes.subarray(0,this.#size)); }
}
