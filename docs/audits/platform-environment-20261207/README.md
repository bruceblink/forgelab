# Platform environment freeze evidence — 2026-12-07

Reference commit: `d93b0d4cd7419fa01da32609280489ad970e37a5` (PR #36).
Environment: `forgelab-go-arm64-20261207`. This record is a verified developer-side environment check and regression of the existing legacy browser path, not completion of G1–G6 or authorization to deploy.

## Actual checks

- Official Node.js 24.22.3 Linux x64 archive verified against the upstream SHA-256 list; `node.sha256` contains the exact selected entry. Host Go 1.27.4 linux/amd64 and pnpm 12.24.0 measured. Web frozen-lockfile installation did not change package/lock/workspace files.
- `platform-check.log`: static and live environment checks, 11/11 Python tests. CI reference versions 3.13.18 (contract) and 3.12.16 (offline) were observed in the already-passed reference main jobs; local Python was 3.13.17. The new CI profiles must independently verify their installed versions.
- `p1-old-validator-negative.log`: four new source coverage rejection tests failed as expected on the actual pre-fix candidate code. `g1-regression.log`: after repair, 182/182 Node tests passed, including four fixed source-coverage negatives, unchanged positive candidate, and edit budget boundary. `python-review.log`: independent schema/fixture/error map review passed. The old candidate corpus and evidence were not regenerated. This does not prove complete active-file inventory; trusted Go metadata and verified exclusions remain G2/G3 work.
- `browser-positive.log`: actual fixed Unkernel distribution and WASM digest checks; actual fixed Go ARM64 archive verification; legacy Go lab pack build; 10/10 host tests, static web build, installed Playwright/Chromium version verification; 14/14 real browser tests. `static-site-inventory.json`: positive reference build, 41 files, 49,671,687 bytes. No deployed site.
- `browser-negative.log`: separate negative asset build without the positive Go lab pack. Actual browser negative matrix 9 passed, 5 intentionally skipped by the existing test matrix, zero failed.
- `source.sha256` binds the relevant actual candidate code, freeze configuration, tests, builders, and existing browser runtime used by these checks. `SHA256SUMS` binds the raw logs, selected release checksum and static inventory. Curl progress control characters are retained in the raw logs.

Reproduction from repository root, using the locked build environment and installed dependencies:

```sh
sha256sum -c docs/audits/platform-environment-20261207/source.sha256
(cd docs/audits/platform-environment-20261207 && sha256sum -c SHA256SUMS)
python3 scripts/check-platform-environment.py --profile browser
python3 tests/platform-environment.test.py
node --test runner/contract/tests/g1.test.mjs runner/contract/tests/g1-source-coverage.test.mjs
# The independent Python schema review uses the existing hashed requirements-g1.txt.
# Positive and negative browser matrices use the existing separate CI asset builds.
```

No v2 Guest-internal complete module run, new experiment, production offline rollout, identity/entitlement validation, or corresponding-source publication is asserted. The new CI includes the existing offline reliability matrix; the local replay recorded here did not rerun that matrix. No platform-core freeze marker is generated; that requires the actual G6 exit evidence.
