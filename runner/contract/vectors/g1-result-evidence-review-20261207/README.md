# G1 registered result evidence review — 2026-12-07

Reference main: `8107a6143798471612811ac968089ab47207b5ff` (PR #38).
Authority: [Runner Contract](../../contract.md), sections 5–8 and 10.
Environment: `forgelab-go-arm64-20261207`; the environment lock and schema
files are unchanged.

This increment is an independent, data-only G1 component review. It is not
a second Runner, a public protocol change, actual Guest execution, or G1/G6
acceptance. No runtime wiring, deployment or experiment registration.

## Scope

- The existing validation module marks an immutable Manifest candidate as
  registry-verified only after verifyBinding succeeds. Registered-result
  validation rechecks the admitted request, exact registry collections,
  Manifest identity/provenance, artifact and base/effective module digest
  projections. Before Manifest verification, a terminal result must still
  retain the full registered not_run collections.
- Raw retained output is bounded to 64 KiB. Test ranges use byte offsets,
  must be ordered and non-overlapping, refer only to observed started
  targets, and must be inside the retained bytes. Extract complete,
  unindented top-level PASS/FAIL/SKIP lines, scoped to each package. Preserve
  UTF-8 replacement and CRLF; ignore indented subtests and partial lines.
  Missing/duplicate/unknown records cannot establish complete evidence.
- Compare the reported checks and output with the derived evidence, enforce
  compile DAG prefix, link/test order, last confirmed test exit, successful
  hard stages before acceptance, nonzero-test priority over missing evidence
  and truncation priority after successful hard stages. Check cleanup
  overrides and cause_reason consistency without inventing a Guest stop.
- `validateRegisteredResult` consumes snapshots supplied by the trusted host;
  it does not verify the factual truth of process/cleanup observations or
  produce terminal events. It must not receive a Worker's claims as if they
  were independent host evidence. Actual resource verification, trusted
  per-stage observations, terminal latch and cancel/deadline arbitration
  remain G4/G5. The old shape-only validator is not an acceptance gate.

## Fixed corpus and review

`../g1-result-evidence-20261207.json` uses the existing synthetic candidate
identity. Fourteen raw byte/range cases have literal expected check states
and unknown names. Python construction used explicitly specified test lines
and states, computed UTF-8 bytes and byte offsets independently, and froze
the resulting hexadecimal bytes, ranges and expected states. It did not
call the JavaScript implementation. The fixed event is synthetic; its
generated archive/binary digests and process statuses are not real observations.

`tools/verify-result-vectors.py` independently reads byte slices and verifies
all 14 literal expectations, fixed result identity and Draft 2020-12 shapes.
No test regenerates or rewrites expected vectors. Existing 20 codec/parser
vectors, the previous synthetic Manifest, Stage 05 vectors and PR #36/#38
historical evidence stay unchanged.

## Actual local verification

- Node.js 24.22.3, Go 1.27.4, pnpm 12.24.0.
- 68 new Node tests, total 250/250 passing; previous 182 preserved.
- 11/11 environment tests, static/live environment identity check.
- Independent Python 3.13.17 with the existing hashed G1 dependencies:
  previous schema/fixture review and new 14/14 byte cases passed.
- New corpus and source/evidence hashes recorded. CI uses its pinned Python
  3.13.18 and retains the earlier positive/negative browser and offline jobs.
  Local actual v2 Guest acceptance is not claimed.

Run from the repository root:

```sh
(cd runner/contract && sha256sum -c vectors/g1-result-evidence-review-20261207/corpus.sha256)
sha256sum -c runner/contract/vectors/g1-result-evidence-review-20261207/source.sha256
(cd runner/contract/vectors/g1-result-evidence-review-20261207 && sha256sum -c SHA256SUMS)
node --test runner/contract/tests/g1.test.mjs runner/contract/tests/g1-source-coverage.test.mjs runner/contract/tests/g1-result-evidence.test.mjs
python3 tests/platform-environment.test.py
# Use the existing hash-locked developer environment from requirements-g1.txt:
python3 runner/contract/tools/verify-review-fixture.py
python3 runner/contract/tools/verify-result-vectors.py
```

Remaining G1 scope: actual bounded artifact byte/archive validation and
fixed adversarial archive vectors, final review of the new replacement
coverage for the unrecovered historical review package, and the component
interface review. The plan's G0 writer handoff remains unverified; no active
Runner edits by this work. G2/G3 supply trusted Go metadata and provenance;
G4/G5 supply actual execution observations and evidence. No new experiment.
