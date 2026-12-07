# G1 candidate 2026-12-07 — machine-readable contract and review vectors

Status: candidate for independent review, **not G1 completion or a production
Runner**. Authority: [contract.md](../../contract.md), sections 2–4, 6–8, 10–11.
Baseline: ForgeLab main `f746536e02dac467c52ada18977eded59d142cf9` (PR #35).

## Provenance and replacement boundary

The original complete 2026-12-03 review package could not be recovered. See
[VALIDATION.md](../VALIDATION.md) and the immutable
[g1-reference-20261207](../g1-reference-20261207/README.md) record. The old
10454-byte manifest digest is not modified or claimed to match this fixture.
This new candidate has revision `candidate-20261207` and independent fixture
construction; it is proposed for reviewed replacement of the missing portion,
not the historical source. The existing 20 fixed parser/codec cases and
Stage 05 vectors remain unchanged.

The synthetic manifest contains 2 packages, 7 compile units, 2 test targets,
3 package-qualified checks, 5 archives and 28 files. All tool/archive and
testmain placeholders are explicitly non-executable; no real toolchain or
source provenance is asserted by the synthetic fields. Never register or
publish this fixture. Registry JSON is a test-only binding projection, not
a production registry/resource locator. The bundle is base64-encoded fixed
gzip/tar bytes split into two chunks. It is not an executable release bundle.

- Canonical bytes: 10074; no final LF.
- Manifest SHA-256:
  `006997a763a194edf62395255c3a7007328a65f4d6462d702da82ec65393979c`.
- Base module SHA-256:
  `02eb00215d0f49cb87dc26a2a708500229f53473f6250d1f0702eefb5a80138f`.
- Artifact SHA-256:
  `b87ace18d8e45242e0e4b5fc31dc534107c88056de3a783e03bc7e671ed8da5b`.

`expected.json` records the independent literal-derived order, digests and
edit. `vectors.json` is a fixed mutation corpus: 46 manifest/binding/recipe
negative cases, 22 request cases, and 5 additional raw parser negatives.
`link-conflict.json` fixes a second negative recipe with the ordinary app
provider substituted for the external test; its expected bytes are the
ASCII-sorted packagefile lines using the SHA-256 of the literal provider ID
as the unit output filename, with LF after each line. The Node test consumes
the fixed descriptor without regenerating the expected hash.

## Implementation scope

`../../schema/` contains Draft 2020-12 structural schemas for the six-field
request, complete Manifest root/nested shape and public event/result, plus
the machine-readable error map. `../../validation.mjs` is a data-only contract
component: strict raw Manifest parsing, a deliberately restricted structural
schema evaluator, cross references, graph/cycle/recipe checks, canonical
identity, request admission, module projection and result shape consistency.
It performs no resource access, Guest launch, file extraction, Go source
analysis, or result acceptance. It is not imported by the current web runtime.

Important distinctions:

- Schema checks are only one layer. Use the exact byte parser for the Manifest;
  ordinary JSON Schema cannot detect duplicate keys, noncanonical numeric tokens
  or byte encoding. Cross-reference and budget checks follow. The validator
  implements a bounded subset of JSON Schema needed by these files, not a
  general JSON Schema engine. The structural schemas do not express every
  conditional, cross-field or identity rule.
- Static cap choices follow section 3.1's proposed conservative pilot limits
  (including 256 KiB raw bytes, depth 24, 32 MiB file and 4096 files). Additional
  bounded collection/node guards are candidate implementation choices; actual
  resource limits still require G2/G5 measurement and contract review.
- `manifestCandidate` creates a candidate identity, not a verified artifact.
  `verifyBinding` compares the candidate digest and identity projection against
  an external binding. `verifyRecipes` checks graph-derived recipe descriptors,
  not actual on-disk recipe bytes. `moduleDigest` calculates a projection, not
  a verified Guest workspace. Source/build constraints, legal Go paths,
  package/test discovery, exact Go recipes, external archives and provenance
  require Go 1.27.4 metadata and G2/G3 validation.
- `validateEventShape` checks envelope and local consistency; it MUST NOT be
  used to declare `accepted`. The registry binding, actual artifact bytes,
  tool verification, raw per-target ranges, actual process exits, cleanup and
  terminal latch remain required in G4/G5. Synthetic event tests are not runs.
- Full raw-archive adversarial extraction, deep fault priority, browser
  compatibility, complete source/edit and lifecycle evidence are not established
  by this component. Test-only mutations run at their specified validation
  layer. No production validation is disabled.

## Reproduction and actual evidence

From the repository root, with Node 24 and Python 3.13 Linux x86_64:

```sh
cd runner/contract
sha256sum -c vectors/g1-candidate-20261207/SHA256SUMS
node --test tests/g1.test.mjs
python3 -m venv /tmp/forgelab-g1-review-venv
/tmp/forgelab-g1-review-venv/bin/python -m pip install --require-hashes --only-binary=:all: --no-deps -r tools/requirements-g1.txt
/tmp/forgelab-g1-review-venv/bin/python -m pip check
/tmp/forgelab-g1-review-venv/bin/python tools/verify-review-fixture.py
```

The Python reviewer independently validates the 3 Draft 2020-12 schemas,
literal canonical bytes, module projections, 2 chunk hashes and 28 archive
file payloads, plus the exact 8 request / 51 terminal mappings against the
human-readable contract. Its dependencies are developer-only and hash-locked
for the CI platform. The test suite does not regenerate the candidate.

To review construction separately:
`python3 tools/build-review-fixture.py /tmp/new-g1-review-candidate`
(new directory only). Compression reproducibility across Python/codec versions
is not assumed. Do not replace the checked-in fixed evidence from a test run.

Actual local validation: Node v24.22.1, Python 3.13.17, 176/176 Node tests; the
independent Python review passed. Raw logs and SHA-256 are in `evidence/`.

G1 remains open: explicit review of this replacement candidate and remaining
coverage, single-writer coordination, use of the sole validator in the actual
production registry/Runner, and exact Go metadata/fault checks remain
required. No runtime/registry registration or deployment in this PR.
