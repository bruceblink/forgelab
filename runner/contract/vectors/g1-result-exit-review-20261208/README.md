# G1 result exit-code review — 2026-12-08

PR #39 review head: `58617c27a45d01e1a935168d79ba7ecf65ff311c`.
Finding: [P1 confirmed compile/link exit evidence](https://github.com/bruceblink/forgelab/pull/39#discussion_r4826419161).

A failed phase alone is insufficient to assert COMPILE_EXIT or LINK_EXIT.
The failed phase must carry an actual nonzero exit or signal (-1), not null
or zero. START and ARTIFACT retain their distinct representations and the
existing public schema. No new protocol fields, environment changes,
production runtime wiring or experiment registration.

The four negative regression tests failed on the exact previous validator,
then passed after repair. Sixteen new tests cover both phases, null/zero
rejection, -1 and positive exit acceptance, and START/ARTIFACT compatibility.
The combined Node suite passed 266/266 with Node 24.22.3. Environment tests
passed 11/11; independent Python review of the fixed schema/fixture and
14 raw evidence cases passed; three-language reference 60/60 passed.
The original synthetic corpus and previous evidence directory remain
unchanged. Its source.sha256 refers to the original PR head, not this patch.
The new source.sha256 binds the corrected source and tests.

Reproduce from repository root:
```sh
node --test runner/contract/tests/g1.test.mjs runner/contract/tests/g1-source-coverage.test.mjs runner/contract/tests/g1-result-evidence.test.mjs
python3 tests/platform-environment.test.py
sha256sum -c runner/contract/vectors/g1-result-exit-review-20261208/source.sha256
(cd runner/contract/vectors/g1-result-exit-review-20261208 && sha256sum -c SHA256SUMS)
```

This review repair does not close G1 or constitute actual Guest execution.
G1's remaining artifact/archive checks and replacement-corpus review,
and the existing G0 writer handoff and G2–G6 gates, remain unchanged.
