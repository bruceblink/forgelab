# G1 Runtime Transition Audit

- Status: audit record, not an implementation or acceptance result.
- Baseline: ForgeLab main at `8df830b0c807cc9f6125d52142f9c91d5abda458`.
- Authority: `runner/contract/contract.md`, contract version 2, Manifest schema version 2, canonicalization `FL-CJSON-1`.
- Runtime target: complete Go module compile, link, and test on Go 1.27.4, linux/arm64, CGO disabled, Unkernel-only, Local-first.

## Evidence boundary

Browser Runtime run 47040307604 is green for the currently exercised legacy path. It does not prove the v2 contract or complete-module execution. The runtime transition remains open.

## G1 gap matrix

### Request envelope

Required v2 fields are:

`contract_version`, `run_id`, `experiment`, `revision`, `timeout_ms`, and `edits`.

Current `web/src/runtime/protocol.mjs` validates the old four-field request:

`run_id`, `experiment`, `revision`, and `timeout_ms`.

It does not enforce the v2 envelope, strict unknown-field rejection, or the v2 edit shape `{path,source}`.

### Registry and manifest

The v2 contract requires a fixed registry binding a manifest, module path, editable-file allowlist, package graph, compile units, test targets, resource roots, and limits.

Current runtime constants still bind one fixed experiment, one revision, and a fixed `CHECKS` array. The optional `validateModule` path accepts a caller-supplied file list. This is not a manifest-bound package graph and must not be treated as v2 admission.

### Complete module execution

The v2 pipeline must inventory every module-owned package, compile the package dependency DAG, link the registered test targets, and execute the registered test checks.

The current host and guest path still accepts the legacy request/source shape. A module-shaped value is passed as an optional extension and is not sufficient evidence that all packages, test variants, import configuration, link configuration, and test entry points are executed.

### Result and error mapping

The v2 contract requires phase-specific results and stable reasons such as `manifest_error`, `compile_error`, `link_error`, `test_error`, and `dependency_error`, with cause and evidence fields.

Current `fromGuest` still maps the old result vocabulary and may collapse distinct phases into `process_error` or `compile_error`. This must be replaced rather than extended with aliases.

### Legacy-path removal

The v2 decision is a breaking replacement. The implementation must remove the fixed-binary, single-file, old-envelope, fixed-check, and fallback branches. Keeping a green legacy branch beside the new runner would create two active protocols and invalidate the acceptance evidence.

## Required implementation order

1. Import the machine-readable schema and fixed vectors from the authoritative contract.
2. Implement strict raw request parsing and v2 admission.
3. Build the registry and manifest-bound package graph.
4. Replace host, worker, guest, compiler, and result mapping with one complete-module pipeline.
5. Add positive and negative tests for the envelope, graph, compile/link/test phases, cancellation, timeout, cleanup, and cache identity.
6. Run the Browser Runtime matrix and record exact commit, toolchain, Unkernel assets, manifest digest, artifact digest, and test evidence.

## Acceptance boundary

G1 is not complete until the new parser, registry, graph model, and fixed vectors are exercised by CI. DBL-1 must remain blocked until G1 through G4 have implementation evidence. This document records the transition gap only; it does not claim local, Guest, or Browser Runtime execution.
