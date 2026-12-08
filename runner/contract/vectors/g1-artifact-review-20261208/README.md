# G1 fixed artifact validation review — 2026-12-08

Reference main: `a4b94cb0f9405e4c57c7dcf01e84fc887a4c2c94` (PR #39).
Authority: [Runner Contract](../../contract.md), sections 3–5, 8 and 10.
Environment: `forgelab-go-arm64-20261207`. No lock, dependency, public
schema or active Runner change.

## Implementation and scope

The existing `validation.mjs` now provides `verifyArtifact(candidate,chunks)`.
The candidate must have been bound to a trusted fixed registry by
`verifyBinding`. Input is a complete array of `{index,data:Uint8Array}`;
resource loading, source origin and cancellation/deadline belong to G4.
Snapshot the exact bytes, verify each chunk and the complete compressed
SHA-256 before decompressing. No resource paths are supplied by the caller
or inferred from archive contents.

Use the locked Node/Chromium native DecompressionStream with small
4096-byte input slices. Check actual consumed TAR bytes against a derived
limit and total file payload against the Manifest expanded_bytes budget
before allocating a file. The derived limit includes at most 1023 bytes
of per-file TAR header/padding overhead, 512 bytes per possible ancestor
directory, and 21 end-padding blocks. Count consumed bytes rather than
platform-specific native output chunk sizes. This is a parser/accounting
bound, not a measurement of native decoder or browser peak memory.
Cancellation, time and actual resource measurements remain G4/G5.

The proposed deterministic G3 packing profile is a single gzip member
(deflate, flags=0, mtime=0, no optional metadata) and POSIX USTAR: regular
files and necessary directories only; unsigned octal fields, zero uid/gid
and mtime, empty owner names/link target, no special modes, device metadata
or extensions. Validate header checksum, exact ASCII relative path,
membership, duplicate entries, file and end padding, lengths and digests.
A single standard trailing directory slash is recognized only for directory
entries; no cleaning/decoding/case folding. Two end blocks are required;
up to 21 zero blocks cover ordinary 20-block record padding. Reject
PAX/GNU/sparse/base-256 extensions. USTAR representability is narrower
than the Manifest's maximum 512-byte path: G3 must reject paths it cannot
represent, not truncate or rewrite them. Confirm the exact profile in
the final G1 review and G3 real builder; this is not a new public schema.

No filesystem extraction or execution. Only after EOF and all member
and recipe checks succeed, return immutable identity/file metadata and
copy-on-read verified byte payloads. No unverified member reaches a Guest.
The base module digest derives from the verified file set. Actual Guest
materialization, effective source bytes, trusted Go metadata, dependency
export data, provenance, tool versions and process evidence are not
established by this component.

## Fixed evidence and corrections

`../g1-artifact-20261208.json` contains 59 independent fixed cases: four
valid bundles and 55 negative cases. Python construction pins each
manifest/chunk/artifact digest independently. Deep mutations rebind the
outer identities, not bypass the checks. The original synthetic bundle is
still used without alteration. Node and Chromium replay the same cases
and the same trust-boundary/snapshot/copy-isolation check (60 total each).
The corpus SHA-256 is
`7e6316685968e02a0a4917a0236c54a236aacd9133562e574f128326de1f72f0`.
The independent Python verifier checks all 59 identity projections and
the four positive actual file sets; it is not an alternative user extractor.

During development, the unfrozen first candidate's excess-zero-tail case
was classified ARCHIVE_LAYOUT before its derived stream cap in Node.
The final candidate counts consumed bytes and expects the earlier
end-padding violation, independent of decoder chunk boundaries. No
historical expected value was changed. The separate declared-file
over-budget case remains EXPANDED_LIMIT.

Also address the [post-merge P1 COMPILE_SYNTAX finding](https://github.com/bruceblink/forgelab/pull/39#discussion_r4835371734).
The two exact original negative cases failed before repair; require verified
base input and either unstarted global preflight or a failed unit with no
observed exit. A complete compiled module cannot claim compile_error,
including via a cleanup override. Six new result regressions pass.

## Actual local verification

- Node 24.22.3: 332/332 combined G1 tests passed (266 previous, 6 syntax
  and consistency regressions, 60 artifact checks).
- Chromium 159.0.8154.6: 60/60 shared artifact checks passed in a real
  secure loopback origin; no actual Guest launch or app build for this replay.
- 11/11 frozen environment tests, original three-language reference 60/60,
  independent Python schema, result and artifact reviews passed.
- Four positive artifacts: original 28 files (3310 bytes), reversed chunks
  with identical identity, 30 files including necessary dirs/USTAR prefix
  and empty file (3313 bytes), and a 29-file payload at its exact 65536-byte
  limit. These are non-executable synthetic artifacts.

Reproduction from repository root:

```sh
(cd runner/contract && sha256sum -c vectors/g1-artifact-review-20261208/corpus.sha256)
node --test runner/contract/tests/g1.test.mjs runner/contract/tests/g1-source-coverage.test.mjs runner/contract/tests/g1-result-evidence.test.mjs runner/contract/tests/g1-artifact.test.mjs
python3 runner/contract/tools/verify-artifact-vectors.py
# With frozen web dependencies and Chromium already installed:
node web/tests/g1-artifact-browser.mjs
sha256sum -c runner/contract/vectors/g1-artifact-review-20261208/source.sha256
(cd runner/contract/vectors/g1-artifact-review-20261208 && sha256sum -c SHA256SUMS)
```

The original 2026-12-03 full review package remains unrecovered; see
[replacement coverage](../g1-replacement-coverage.md). G1 is still open
for final replacement/packing/interface review and writer coordination.
The actual G2–G6 gates and historical evidence are unchanged. No release,
deployment, production registry import or research expansion.
