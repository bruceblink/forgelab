# ForgeLab F3.6 — Corresponding Source Distribution

> 2026-12-09 负责人现行政策：[许可来源与技术验收决议](audits/g2-owner-license-policy-20261209.md)。ForgeLab 当前自有源码采用 [AGPL-3.0-only](../LICENSE)，第三方组件保留各自许可；许可及对应源码法律合规结论作为风险记录，不再独立阻塞内部技术验收或发布流程。下文和历史预检脚本保留原始候选的实际 BLOCKED、完整性及风险诊断，不改写历史、不作为新版本的许可证审批门禁。真实技术校验、权限、鉴权和发布授权继续有效。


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

The checked-in Python 3.12+ standard-library tool scripts/source-candidate.py builds a deterministic uncompressed tar stream from the explicitly registered catalog set for the verified runtime’s exact upstream tag. The historical 0.2.0 set consists of two fixed catalogs. It verifies source bytes against SHA-256 and upstream digests where present; rejects symlinks, unsafe paths, wrong runtime inventory/manifest/worker binding and output nested in source/runtime/web trees; copies only catalog-listed files, plus four fixed evidence files and the selected catalog files (six evidence files for the historical 0.2.0 candidate). It writes ordered source-part-00000.bin ... source-part-NNNNN.bin files, capped at 24 MiB, then the canonical source-candidate.index.json. It verifies the candidate before making the staged output visible. No network, credentials, archive extraction, upload, or public-approval switch.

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


## Unkernel 0.3.0 source candidate migration (2026-12-01)

PR #13 [P1 review](https://github.com/bruceblink/forgelab/pull/13#discussion_r4746950753) was reproduced on main 0dc738167604fbcf8cf0b0d01bbdb37b1e983fdc with an actual Go 1.27.4 / Node 24 / pnpm 12.24.0 reference build. The old catalog rejected the new kernel with `kernel not covered by audit`. The historical 0.2.0 catalogs, candidate index, closure evidence and preflight remain byte-for-byte unchanged.

The explicit [catalog registry](audits/source-provenance-catalogs.json) selects a single registered set for the verified runtime's exact tag, then checks the audited kernel digest. Unknown tags, mismatched kernels, supplemental catalogs referring to another primary, missing sources and non-reference builds fail closed. The new catalog additionally binds the complete 21-file distributed Unkernel inventory; matching the kernel alone is insufficient for this version. No automatic catalog discovery or fallback is allowed.

The [new provenance catalog](audits/source-provenance-unkernel-v0.3.0-261129-61519ce-20261201.json) records the exact upstream commit 61519ce4e5ce3a34fe06d72844a40dbe188673da, verified release package and kernel SHA-256, exact-commit source archive compared with 1,107 Git archive members, and the runtime vendor inventory. It revalidates 161 unchanged source inputs from the historical collection and replaces the old Unkernel archive with the independently checked 0.3.0 source archive. Linux base, LLVM, Binaryen, Zig build inputs, BusyBox pin, GL/VA/Vulkan pins and relevant lockfiles were compared; Linux changes from 56 numbered patches to an explicit 38-entry series, virgl from 20 to 21 patches. The guest base adds kwhotplug, and six embedded regular files changed; BusyBox bytes match the prior audited binary. Historical patch-application and rebuild outcomes are not carried forward as 0.3.0 results.

Verify the collected input bytes (not an assembled candidate) by explicitly specifying the release:

```sh
node scripts/verify-source-candidate.mjs /isolated/sources v0.3.0-261129-61519ce
```

The new local reference candidate contains 162 source inputs, five evidence members and 35 parts (857,006,080 bytes). All physical parts and every archived source/evidence member were verified. The [new candidate index](audits/source-candidate-unkernel-v0.3.0-261129-61519ce-20261201.index.json) binds runtime release ID `502d0b4809c0be9cf47dd4da609014f16224411b68434db060736fe6716321ad`, index SHA-256 `67f2dd4b5e6d9c5e194774982d82a0b4db68efe1c73d9e6e7d627ef4aef684eb`, and archive SHA-256 `d33cd1d31015112948e4f35bd498d674b31906b88c37a71c9397f4d941ff502b`. The previous real 35-part archive was independently reverified against its unchanged trusted index.

The new default release preflight binds the new candidate and [closure evidence](audits/source-closure-unkernel-v0.3.0-261129-61519ce-20261201.json). It returns BLOCKED (exit 2), even with the physical candidate verified. New patch application, full upstream rebuild, exact static linked-library closure, complete notice review, live Pages/Keystone acceptance, durable public source access and owner approval remain incomplete. This is an internal partial source candidate only; no upload, publication, deployment, or architecture change.

Regression evidence: the versioned source-candidate suite passed 13 tests, preflight suite passed 9, Node offline-manifest/browser-notice/Pages hook suites passed 6, and host suite passed 9. A second real 0.3.0 candidate build reproduced the same index; rebuilding the actual historical 0.2.0 candidate reproduced its unchanged trusted index. Wrong source-root/tag combinations were rejected. No full upstream rebuild or live Pages/Keystone acceptance was performed.

PR #15 follow-up review: allowing reconstruction of historical candidates must not allow a 0.2.0 kernel to be combined with 0.3.0 SDK bytes. The historical pinned tarball was independently checked against all 19 files of the original reference distribution; their exact inventory is recorded separately in the registry, bound to the original package and kernel digests. Both supported releases now require a complete matching vendor inventory, with no missing-inventory fallback. The original catalogs and candidate indexes are unchanged. The fixture's own manifest must also identify the reference build, Go 1.27.4, ARM64, the selected upstream tag and the actual kernel/fixture digests; rehashing outer inventories cannot override a conflicting inner manifest. Local revalidation: 17 source-candidate tests, 9 preflight tests, 6 Node offline/Pages tests and 9 host tests passed. Both real 35-part candidates reproduced their existing trusted indexes; a real mixed-SDK runtime and a negative-control manifest wrapped in a reference inventory were rejected. Physical 0.3.0 candidate verification still returns BLOCKED (exit 2) at release preflight. This is integrity checking, not proof of fixture compilation, full corresponding-source closure or permission to publish.

PR #15 P2 follow-up (2026-12-01): remove the importable build function's explicit catalog override. The checked-in version registry is now the only catalog-selection authority for both CLI and Python callers. Tests isolate catalog selection with a temporary registry, rather than a production override. Regression coverage rejects the removed keyword and positional override, a missing registered primary even when a matching unregistered alternative exists, a matching but unregistered release, and a registered primary for a different version; unregistered catalog files are excluded from candidate evidence. Reproduced the original arbitrary-catalog acceptance before the fix. After the fix, 22 source-candidate tests, 9 release-preflight tests, 6 Node offline/Pages tests and 9 host tests passed. Both actual 35-part source candidates reproduced the existing trusted indexes. The physical 0.3.0 candidate again passed integrity verification and the release preflight returned BLOCKED (exit 2). No audit catalog, candidate index, build configuration or publication policy changed.

## Unified Runner source closure (2026-12-03)

The [Unified Runner Contract](../runner/contract/contract.md) changes the future Go experiment artifact closure to complete fixed modules, including sources, fixtures, generated recipes, tools and all bound dependencies. Existing audit indexes and historical corresponding-source candidates remain immutable and tied to the exact runtime they covered. New runtime release identity requires its own source/license/provenance audit, not a relabeling of old evidence. No new distribution or release approval is granted by the design update.
