# G1 staged interface review — 2026-12-08

Reviewed baseline: PR #40 head `4dc85c773440e656d5bfb248683f3b0b3277648e`.
Environment and all historical fixed input bytes remain unchanged.

Four original regression tests failed on the exact unmodified baseline
(before.log). The corrected implementation passes those tests and three
additional snapshot/order regressions. The combined Node suite is 339/339.

## Interface decisions

- Verify path components and directory ancestors using exact spelling and
  case-folded collision detection; never normalize an unsafe path into an
  accepted path.
- Separate structure/identity from dependency verification. The diagnostic
  manifestCandidate performs full graph validation. verifyBinding checks
  structure and independently trusted Registry identity; this is not an
  execution-ready artifact. verifyArtifact checks indexed chunks, compressed
  bytes and actual TAR/file identities before graph/recipe checks, and only
  then provides verified file copies and a frozen execution order. The order
  getter on a candidate is diagnostic and must not authorize execution.
  Early terminal events without compile progress do not consult a possibly
  invalid dependency graph.
- Snapshot registry and edited byte inputs before asynchronous hashing.
  Request admission retains the 64 KiB total edit budget. Module digest
  projection additionally enforces the full expanded workspace budget
  before deriving any effective digest; actual Guest readback and Go source
  constraints remain G4/G5. The historical source-coverage test previously
  admitted a 65536-byte edit projection despite the fixture's smaller
  remaining expanded space. Its live expectation is corrected to distinguish
  request admission from workspace rejection; prior test evidence is not
  rewritten.
- The fixture's base payload is 3310 bytes. With the selected replacement,
  62264 UTF-8 bytes is the exact allowed workspace boundary; 62265 is
  rejected as EDIT_EXPANDED_LIMIT even though request admission succeeds.

## Independent review

The new fixed JSON interface corpus is generated independently using
Python canonical serialization and arithmetic; verify-interface-vectors.py
checks its graph mutation identity, directory collision and exact byte
boundary. The previously executed Go reference program is archived unchanged
in tools/verify-artifact-reference.go (SHA-256
e61886bd5e8a03f49e7d1a1bde3e8081025517edb90057dcb6a6fa39c354401f).
It rechecks the complete original synthetic Manifest, canonical/module
digests, seven-unit DAG, all 59 outer artifact identities and four positive
actual file sets; it produces new synthetic USTAR/gzip artifacts using the
Go standard library. verify-go-repacked.mjs rebinds and verifies those four
artifacts in the same JavaScript component. These developer-side reference
programs only consume trusted, fixed fixtures; they are not alternative
runtime extractors. New Go artifacts have independent compressed identities.

Actual local replay: 339/339 Node, 60/60 Chromium artifact checks,
11/11 environment tests, three-language reference 60/60, independent
Python/Go reviews and 4/4 Go repacks. See bound logs and source hashes.

## Reproduction

From the repository root with the frozen toolchain/dependencies installed:

```sh
node --test runner/contract/tests/g1.test.mjs runner/contract/tests/g1-source-coverage.test.mjs runner/contract/tests/g1-result-evidence.test.mjs runner/contract/tests/g1-artifact.test.mjs runner/contract/tests/g1-interface.test.mjs
python3 runner/contract/tools/verify-interface-vectors.py
python3 tests/platform-environment.test.py
node web/tests/g1-artifact-browser.mjs
export GOTOOLCHAIN=local GOWORK=off GOPROXY=off CGO_ENABLED=0
review_dir=$(mktemp -d)
go run runner/contract/tools/verify-artifact-reference.go "$PWD/runner/contract" "$review_dir/repacked"
node runner/contract/tools/verify-go-repacked.mjs "$review_dir/repacked"
sha256sum -c runner/contract/vectors/g1-interface-review-20261208/source.sha256
(cd runner/contract/vectors/g1-interface-review-20261208 && sha256sum -c SHA256SUMS)
```

The authority now expressly permits reviewed independent replacement of
unrecoverable historical vector bytes, rather than silently treating the
new corpus as the lost original. The restricted gzip/USTAR profile is
fixed for the initial implementation; paths that USTAR cannot represent
must be rejected, never truncated. This is a proposed G1 acceptance
revision until exact-head CI and ordinary review complete. Real Go
metadata, testmain/recipe and dependency provenance require G2/G3.
G4/G5 still require actual Guest materialization, execution, terminal
latch and resource evidence. G0 single-writer handoff is not verified.
No active Runner, new experiment, deployment or G1 closure claim.

The new before.log strips only trailing horizontal whitespace for Git hygiene;
raw developer log SHA-256: 049ea6640daa5d6bcd3a036ec5cd64224e83d42dfbb29e86702691f963549bfc.
