# ForgeLab G1 independent reference check — 2026-12-07

Source baseline: 935483de34016424a6efdf7d4073358550ab4c15.
Input: runner/contract/vectors/canonical-vectors.json, copied byte-for-byte.
Authority: runner/contract/contract.md (FL-CJSON-1).
Scope: independent reference checks only. Not production schema/Manifest parser,
not registry, graph, compiler, or Guest implementation. No repository changes.
Do not treat the reference scripts as production-ready parsers: they have only
been exercised against the existing 20-vector corpus.

Re-run from this directory:
  sha256sum -c SHA256SUMS
  python3 reference.py
  node reference.mjs
  GOTOOLCHAIN=local GOWORK=off GOPROXY=off CGO_ENABLED=0 go run reference.go

Observed: Python 3.13.17, Node v24.22.1, Go 1.27.4 linux/amd64.
Each passed 4 canonical byte/hash cases and 16 raw parser negative cases.
See verification.log for the actual execution transcript.

G1 remains BLOCKED: the full original v2 fixture, canonical fixture, archive,
manifest/error/request vectors and verification script have not been recovered.
A Library copy of manifest-vectors.json was inspected; its format is
DBL-CJSON-1-fixed-vectors-v1, 36 negative and 36 error-mapping cases.
Its M01 canonical length is 10435 and expected manifest digest is
7df0e6ad676c2edff841ff6143c36698ddfdc5cb32b69f541f7ddc70375de657.
The current contract validation record expects 10454 bytes and
767b0dd21c3726c8649baf11486d80c07ea9a650496d795b8c683568b72b5548,
with 39 negative and 41 error-mapping cases.
The old file is not a substitute. No expected values have been regenerated.
The contract designates dot as sole runtime writer. Actual task ownership and
worktree still need verification. No runtime edits, push, PR or deployment.
