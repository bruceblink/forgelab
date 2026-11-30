# ForgeLab F3.6 — Corresponding Source Distribution

Status snapshot: 2026-11-30. **Partial source candidate, not publication approval.** Main a1d1d08 remains online-only. PR #12 is a draft; the F3.5 head 819e455 passed CI and Browser Runtime. This document records the actual F3.6 engineering validation, not a finding of legal compliance.

## Distribution architecture

Keep the browser runtime and corresponding source distribution separate. The runtime's offline release ID is the SHA-256 of offline-manifest.json. A source candidate index binds that release ID, exact final runtime inventory SHA-256, generated Service Worker SHA-256, kernel SHA-256, Go manifest and fixture digests, browser notice digest and source catalog digests. The source archive is not a runtime asset; do not include the parts, the index or source files in web/dist, Cache Storage or the browser manifest.

GPLv2 section 3 requires a compliant corresponding-source distribution method when distributing object code. The [license](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) and [GPLv2 FAQ](https://www.gnu.org/licenses/old-licenses/gpl-2.0-faq.html#SourceAndBinaryOnDifferentSites) are the review basis. For network delivery, arrange durable equivalent source access, adjacent clear instructions, and preserve the exact version while its binaries are offered. A source candidate digest is not a signature, legal opinion or release approval.

The [Pages limits](https://developers.cloudflare.com/pages/platform/limits/) currently specify 25 MiB per file and deployment retention (30 days; latest 100 plus current production excepted). A historical preview URL cannot be the sole durable source location. Proposed: versioned source downloads in a separately authorized static source location or a reviewed public source release with stable retention and integrity records; no repository visibility changes, Cloudflare policy changes, paid services or public source releases were performed by this stage. Choose the long-term location after source closure and owner approval. If a future deployment uses Pages, each chunk must be <=24 MiB and remain outside the runtime distribution and precache.

## Supplemental source acquisition

The F3.5 catalog records 147 inputs (146 published/pinned checksum matches and one exact virglrenderer commit archive). F3.6 collected 15 supplemental inputs (645,735,440 bytes), including:

- Emscripten 5f63ff2e370da7e6fffd8f54379860bdd18118f9, LLVM 5f47feeedda059f88c30ca6f11109faa5ce5428c, Binaryen a631c1445ced72a905b3303b26f148fc706647dd, as pinned by the Emscripten DEPS file from F3.5.
- LLVM ca7933e47d3a3451d81e72ac174dcb5aa28b59d1 (kernel toolchain source), Zig 0.16.0 source archive matching its official download index SHA-256.
- Verified upstream Unkernel checkout archive, x/sync v0.7.0, the exact Alpine BusyBox/musl/utmps/skalibs build recipes, Emscripten DEPS, retrieved spirv license, kernel and Zig checksum records.

The exact-commit archives have observed SHA-256 recorded rather than claiming independently signed archive digests. Archive inspection confirmed Emscripten musl code and COPYRIGHT, Emscripten runtime libraries, LLVM compiler-rt builtins and license, kernel LLVM/lld license, and Zig bundled musl, glibc and compiler runtime source. The collection deliberately over-includes build toolchain sources; it is not a minimal corresponding-source determination. Still unresolved: exact BusyBox linked library provenance, precise compiled runtime/library source and notice closure (including Emscripten and guest linked code), complete GPL source review and durable recipient availability. Full recompilation and Linux checksum-list signature verification were not performed.

See [F3.5 provenance](audits/source-provenance-20261130.json) and [F3.6 supplemental provenance](audits/source-provenance-f36-20261130.json). The collected third-party source archives remain in the isolated test environment, not Git. ForgeLab's own repository is now public, independently of the candidate archive.

## Candidate format and tooling

The checked-in Python 3.12+ standard-library tool scripts/source-candidate.py builds a deterministic uncompressed tar stream from the two fixed source catalogs. It verifies source bytes against SHA-256 and upstream digests where present; rejects symlinks, unsafe paths, wrong runtime inventory/manifest/worker binding and output nested in source/runtime/web trees; copies only catalog-listed files, plus six evidence files. It writes ordered source-part-00000.bin ... source-part-NNNNN.bin files, capped at 24 MiB, then the canonical source-candidate.index.json. It verifies the candidate before making the staged output visible. No network, credentials, archive extraction, upload, or public-approval switch.

```sh
python3 scripts/source-candidate.py build \
  --source-root /isolated/sources \
  --runtime-dist /isolated/runtime \
  --runtime-inventory /isolated/runtime-inventory.json \
  --output /isolated/new-candidate
```

Retain the exact index SHA-256 and expected release ID independently of the archive. Verify all part names/order, sizes, individual digests, complete archive digest, and release binding before reassembly; a wrong trusted index or runtime ID is rejected. The verification command optionally writes a new tar only after the full check succeeds. No existing output is intentionally overwritten.

```sh
python3 scripts/source-candidate.py verify \
  --directory /isolated/new-candidate \
  --index-sha256 EXPECTED_INDEX_SHA256 \
  --release-id EXPECTED_RUNTIME_RELEASE_ID \
  --archive-out /isolated/reassembled.tar
```

## Actual acceptance

Reference: positive PR #12 Browser Runtime [run 46364231491](https://github.com/bruceblink/forgelab/actions/runs/46364231491), artifact 15351094589, ZIP SHA-256 baf9bc895a8b4de1f47ce66c1d9e8694d47d727c41a21d688600667a3b09dcd3. This PR artifact's synthetic merge SHA is 0915ce8599a081dbdedb9042b64141ad2255c654; its tree 83608c36d03015d71af288810098a645e486092e equals F3.5 head 819e455. All 39 reference files (46,486,177 bytes) were checked. Using the audited offline packager, the local derived runtime has 42 files (46,503,376 bytes). This is not the earlier Pages preview or live production generation.

- Runtime release ID: db02adaa34e9bd7739ba5a60acf34c5b9c6048367f105c115fe19787417013c2
- Runtime inventory SHA-256: b3b18fd27008ce1425a9b2559da030a7c17e36a95b9cad1e5e18d4b215c4a640
- Source candidate: 162 inputs, 35 ordered parts, 856,217,600 bytes (last part 579,584 bytes).
- Archive SHA-256: 93569f0c12d33787fd6a58213878eb78fbea8c10f12aea3ee7ef30ac1818acfa
- Exact candidate index SHA-256: ae3e678898c6d85d36424265d218e45879ae848502e3fb1eaa1c4c3e85c51ef7

[Actual candidate index](audits/f36-source-candidate.index.json) records all part digests. In Sprite forgelab-f3-20261130, the candidate is at /tmp/f3/f36/candidate and verified tar at /tmp/f3/f36/reassembled.tar. A second full build produced a byte-identical index; verification reassembled the full archive and compared all 162 source members to catalog sizes and digests and all six evidence entries to their expected roles/binding. Seven unit tests cover deterministic roundtrip, missing/extra parts, same-length corruption, swapped parts, wrong index/release, corrupt source, unlisted runtime, symlink, nested/existing output. Static verifier rejects candidate index and parts in dist; the positive offline regression runs these tests. The final full HTTPS runner on the exact F3.5 CI reference artifact also returned PASS: seven Python tests, six Node tests, and five actual Go 1.27.4 Guest runs (14.750, 15.857, 15.247, 15.560, 16.991 seconds), all five acceptance checks per run and exit 0. No production/Pages offline browser claim. Candidate state remains PARTIAL_SOURCE_CANDIDATE_NOT_PUBLICATION_APPROVAL.

## F3.7 gate (initial requirements)

Complete exact linked-library/source and notice review; decide version-specific durable distribution location, retention, recipient access and approval. Build a new reviewed candidate if source inputs change. Existing public production binary distribution requires prompt owner/legal review as well; no compliance conclusion is made here. Separately obtain a legitimate Access preview authorization path, evaluate credentials:omit and live Keystone auth/entitlement boundaries, then run real Pages offline acceptance. Keep PR #12 draft and production offline mode disabled. Do not publish this partial archive or treat local integrity checks as source compliance.

## F3.7 actual outcome and durable delivery decision

F3.6 head 1940e99 passed CI 46366978107 and Browser Runtime 46366978242. The F3.6 physical 35-part candidate was verified again in F3.7; no source inputs were changed, and its index, runtime and archive digests remain identical. Additional build evidence is separate from the source candidate, not a new source archive. Guest initramfs and virgl were rebuilt byte-identically; the locked Naga Wasm was rebuilt offline and passed the upstream non-GPU suite. The corresponding-source and license-review gates remain open (see [source release gate](source-release-gate.md)).

The owner has since made ForgeLab public. Prefer dedicated versioned source release assets in the existing public ForgeLab repository, after complete review and explicit release approval; a separate source-only repository is optional rather than required. The current partial 856 MB archive would fit the per-file GitHub Release limit, but the final reviewed archive may differ. Keep the exact version-to-source index, complete archive/part hashes, independently stored backup, source notices and reconstruction instructions. Do not create a new repository or publish any source release without owner approval. Cloudflare R2 Standard is an alternative requiring account/billing authorization; free-tier limits are account-wide and do not guarantee no cost. Do not use expiring CI artifacts, a private repository, or historical Pages URLs as the only recipient source. Publish reviewed sources and verify full unauthenticated recipient download before enabling any new public offline distribution; preserve versions while the corresponding binaries remain offered, with no automatic source deletion on runtime updates. A retirement decision requires human review of all remaining distribution/offer obligations. See [GitHub release limits](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases#storage-and-bandwidth-quotas), [R2 pricing](https://developers.cloudflare.com/r2/pricing/) and [GPLv2 FAQ](https://www.gnu.org/licenses/old-licenses/gpl-2.0-faq.html#SourceAndBinaryOnDifferentSites).

## Public repository update (2026-11-30)

Anonymous Git clone of the exact production main a1d1d08 succeeded. All 16 tracked Go experiment files, including acceptance, solution, tests and vendored x/sync, and two build scripts were hashed; see [public source evidence](audits/public-source-access-20261130.json). GitHub reports public visibility but no detected repository-level license. No license choice is implied by visibility. The currently verified ForgeLab source access is a distinct fact from third-party corresponding source completeness and durable archive delivery, which remain blocked. The F3.6 partial archive/index and F3.7 evidence/gate bindings are unchanged. Do not upload the partial archive or infer publication approval from a public repo.
The updated immutable public experiment link changes opensource.txt and therefore the derived offline release ID (local a3b1776ab1f6265879f0dbc5b2444ad725beca246273c4d76b933e45355b5d2b); the historical candidate must not be reused as release approval for it. Rebuild a matching reviewed source package when the final release is selected.
