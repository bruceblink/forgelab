# ForgeLab F3.7 — Source Closure & Release Gate

> 2026-12-09 负责人现行政策：[许可来源与技术验收决议](audits/g2-owner-license-policy-20261209.md)。ForgeLab 当前自有源码采用 [AGPL-3.0-only](../LICENSE)，第三方组件保留各自许可；许可及对应源码法律合规结论作为风险记录，不再独立阻塞内部技术验收或发布流程。下文和历史预检脚本保留原始候选的实际 BLOCKED、完整性及风险诊断，不改写历史、不作为新版本的许可证审批门禁。真实技术校验、权限、鉴权和发布授权继续有效。


Status: 2026-11-30. Main a1d1d08 remains online-only. PR #12 stays draft. F3.6 head 1940e995c56ad2f6730b50a4a4c09df079d60280 passed [CI](https://github.com/bruceblink/forgelab/actions/runs/46366978107) and [Browser Runtime](https://github.com/bruceblink/forgelab/actions/runs/46366978242). F3.7 adds rebuild evidence and a read-only fail-closed preflight, not release approval or a new runtime.

## Actual source rebuild evidence

[Machine-readable evidence](audits/source-closure-f37-20261130.json). The upstream tag v0.2.0-261127-3b71fa5 resolves to 3b71fa5637821e8db851a5cd63a7899c9eefe0c3; [upstream release run 46026339147](https://github.com/pithings/unkernel/actions/runs/46026339147) completed successfully. Public HTTPS downloads from lab.likanug.top of unkernel.wasm, virgl.wasm and kwvk-naga.wasm were compared against the earlier verified CI vendor files and matched all three SHA-256 digests. This checks actual public binary identity, not legal compliance or the preview.

### Guest initramfs

Using the exact upstream source checkout, official Zig 0.16.0 Linux x86_64 archive (SHA-256 70e49664a74374b48b51e6f3fdfbf437f6395d42509050588bd49abe52ba3d00), pinned BusyBox APK and Vulkan/libva header archives, the original guest/base/build.sh was run with KW_RELEASE=1 and independent build/cache directories. The production unkernel.initrd custom section and the newly built base.cpio are both 1,562,712 bytes with SHA-256 b8d93c20ec55decdae6ce6103d393c9278eb76d75936b95967f3c71a052bef1d. The byte comparison passed. The rebuilt kwbox, libvulkan_kw.so and kw_drv_video.so also match the actual embedded files individually. The BusyBox APK was reused; BusyBox itself was not rebuilt from source. The Linux kernel and emulator were not rebuilt in this stage.

Reproduction prerequisites: a disposable Linux checkout at the exact upstream commit, the verified Zig binary archive and the three verified input archives placed under vendor/downloads with names busybox-static-1.37.0-r31.apk, vulkan-headers-1.4.309.tar.gz, and libva-2.22.0.tar.gz. The input hashes are defined in upstream guest/base/pins.sh, vk/pins.sh, and va/pins.sh. With ZIG pointing to the extracted official executable:

```sh
KW_RELEASE=1 KW_BASE_OUT=/isolated/base-rebuild \
  KW_BUILD=/isolated/guest-build ZIG=/isolated/zig/zig \
  bash guest/base/build.sh
sha256sum /isolated/base-rebuild/base.cpio
```

Compare the output with the decoded unkernel.initrd custom section (it was uncompressed cpio in this release). The toolchain version and pinned input digests must match; do not replace the published binary with a newly rebuilt one.

### virglrenderer

Executed the original upstream gl/wasm/build.sh all in the same isolated checkout, with separate KW_BUILD. The script validates the Emscripten 6.0.13 archive pinned in gl/wasm/pins.sh, checks the virglrenderer commit ca50e008863837e094747a69974dde3ae148aeaa, and applies its 20 patches. Meson 1.12.1, Ninja 1.13.2 and Python yaml/Mako were installed in the isolated test environment; the first configure failed because yaml was absent, then succeeded with the dependency installed.

Both output files match the release byte-for-byte: virgl.wasm (487639 bytes) and virgl.mjs (111371 bytes). Hashes are in the evidence JSON. The build log shows Emscripten generating system libraries including libc.a and libdlmalloc.a. This is strong source correspondence evidence for the compiled GL artifacts. No GPU validation was run; complete redistributed notice/license review is still a separate gate.

```sh
KW_BUILD=/isolated/virgl-build bash gl/wasm/build.sh all
sha256sum /isolated/virgl-build/gl-wasm/virgl.wasm \
  /isolated/virgl-build/gl-wasm/virgl.mjs
```

### Naga

All 36 Cargo.lock registry source archives were checked against their lockfile SHA-256, extracted into an isolated vendor tree with .cargo-checksum.json, and resolved using a Cargo source replacement and CARGO_NET_OFFLINE=true. The normal wasm32 dependency graph contains 34 distinct packages including local kwvk-naga; normal+build contains 36 including the local package. These are resolver package counts, not proof that every package is linked into the shipped Wasm.

Using the available Rust 1.99.1 and matching wasm32-unknown-unknown standard library, cargo build --release --locked --offline --target wasm32-unknown-unknown succeeded. The original and rebuilt Wasm imports/exports match. Both artifacts independently ran the pinned upstream vk/naga/test/run.ts --no-gpu suite: 130 checks passed, zero failed, including malformed-input recovery. The rebuilt Wasm has a different digest from the published Wasm. The exact release Rust toolchain and postprocessing are not established by the upstream release log. No GPU execution or full binary reproducibility is claimed.

```sh
CARGO_NET_OFFLINE=true cargo build --manifest-path vk/naga/Cargo.toml \
  --release --locked --offline --target wasm32-unknown-unknown
# In a disposable upstream checkout only, place the selected wasm at
# vendor/build/vk/kwvk-naga.wasm and run once per artifact.
node vk/naga/test/run.ts --no-gpu
```

Source replacement must first point to the verified local registry sources. Preserve original and rebuilt artifacts separately.

### BusyBox: precise remaining limitation

The exact embedded BusyBox matches the pinned aarch64 APK, whose .PKGINFO and current Alpine v3.24 index agree on version 1.37.0-r31, aports commit c3ef5d10e6ef6528852c51f0564963e2f8c1be19 and build timestamp 2026-01-10 15:38:28 UTC. The related [edge aarch64 build log](https://build.alpinelinux.org/buildlogs/build-edge-aarch64/main/busybox/busybox-1.37.0-r31.log) actually records installing utmps-static 0.1.3.2-r0 and skalibs-static 2.14.5.0-r0 and building the static APK, consistent with the archived candidate recipes. It also records linux-headers 6.18.4-r0 and openssl-dev 3.5.4-r0. But it identifies abuild 3.16.0-r0 and a later start timestamp; the actual APK identifies abuild 3.17.0_rc1-r1. It does not prove the exact linked library binaries. Current v3.24 package index versions (musl 1.2.6-r3, utmps-static 0.1.3.3-r0, skalibs-static 2.15.0.0-r0) have changed and cannot establish historical linkage. No exact matching builder record was obtained. Retain this as unresolved and seek the precise build provenance from the distributor before asserting complete source correspondence. Do not replace this uncertainty with a latest-version assumption.

## Release preflight and retention

The [F3.6 index](audits/f36-source-candidate.index.json) is unchanged. The actual 35-part 856217600-byte candidate was reverified using its trusted index and expected runtime release ID. New rebuild evidence is an external audit record, not a replacement source archive. [Gate record](audits/f37-offline-release-gate.json) binds the exact candidate, runtime inventory, complete archive and F3.7 evidence hashes.

```sh
python3 scripts/check-offline-release.py \
  --record docs/audits/f37-offline-release-gate.json \
  --index docs/audits/f36-source-candidate.index.json \
  --evidence docs/audits/source-closure-f37-20261130.json \
  --candidate-directory /isolated/source-candidate
```

Exit 2 means BLOCKED; exit 1 means invalid records/digests. Omitting --candidate-directory checks the records only, not physical archive bytes. No success/public promotion path exists for the partial schema, even if status flags are edited. The tool does not verify a legal decision, owner identity, or signature; records must be independently reviewed. It is intentionally a read-only preflight, not wired to automatic production deployment. Current production offline enablement remains absent. Unit tests run in the existing positive offline regression. The exact F3.6 positive CI artifact 15353166113 (ZIP SHA-256 cb11ddf6ac0e61f5aaa82cdf69a3a51d62861a2b8d528a773779463625e47752) was downloaded and all 39 inventory entries rechecked; its inventory matches the F3.5 reference used for the candidate. F3.7 local validation passed seven source-candidate tests, seven release-gate tests, and six Node tests including Pages packaging; the real 35-part candidate returned BLOCKED after successful integrity verification. No new full browser regression was run in F3.7; the unchanged runtime already passed F3.6 Browser Runtime CI, and the new checks will run in the PR CI.

The blocked items are complete source review, complete license notice review, durable recipient download, retention/recovery, authorized Pages preview, live Keystone entitlement validation, and owner release approval.

After the owner's public visibility change, recommended long-term delivery is a dedicated versioned source GitHub Release in the existing public ForgeLab repository, following explicit approval and source review. A separate source-only repository is optional. No automatic publication of source archives. Keep exact binary-to-source mapping, independent backup, and an immutable version index. A recipient must be able to download the complete source without a private GitHub account or additional payment, verify all bytes, and reconstruct the archive. Source should stay available while corresponding binaries are offered; do not garbage-collect source just because a newer runtime ships. A three-year written-offer method has different requirements and is not selected here. R2 Standard is an alternative with account-wide free limits and possible charges, not provisioned. CI artifact expiry and Pages deployment retention make them unsuitable as the sole persistent source location. See [source distribution](source-distribution.md), [GPLv2 text](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) and [GPLv2 FAQ](https://www.gnu.org/licenses/old-licenses/gpl-2.0-faq.html#SourceAndBinaryOnDifferentSites).

## Remaining actions, not new speculative milestones

1. Resolve exact historical BusyBox linkage and remaining applicable source/license closure with qualified owner/legal review. Full reproducible builds are useful evidence, not a universal GPL condition.
2. Obtain owner authorization for a reviewed durable source delivery location and independent backup; test actual full recipient download before new public distribution. Existing public production binaries also need prompt review; current evidence does not establish compliance.
3. Establish a legitimate protected preview access path without broadening existing deny-everyone policies arbitrarily. Test real Pages offline behavior, then Keystone sessions, permission refresh/revocation and logout. The local HTTPS suite does not substitute for either.
4. Only after the above, review PR #12 for merge and separately authorize production offline enablement. No access rules, repository visibility, DNS, hosting settings, paid resources, or public release changed in F3.7.


### Public repository and CI follow-up (2026-11-30)

The owner changed repository visibility to public. Anonymous clone of the exact production commit a1d1d08 and SHA-256 records for 16 experiment files and two build scripts are available in [public source evidence](audits/public-source-access-20261130.json). GitHub does not detect a repository-level license; no license or source publication was authorized by this visibility change. Retain the original candidate and gate record: complete corresponding source, license review, durable recipient archive verification and release approval are still open.

F3.7 CI 46370442613 passed. [Browser Runtime run 46370442614](https://github.com/bruceblink/forgelab/actions/runs/46370442614) failed in the positive offline multi-tab check at immediate page.workers observation after running, with the negative matrix passing. Host emits running before creating the Worker, and Playwright receives the creation event asynchronously. The test now subscribes before clicking to the exact Guest Worker URL, confirms its liveness before the update, and checks disappearance after terminal state with a bounded DevTools event-delivery wait. No runtime timeout, acceptance semantics or version isolation checks are weakened. Actual isolated full HTTP regression and full HTTPS regression (with the updated public source index) each passed, including five observed Worker starts, five real Guest runs and 25/25 acceptance checks per suite. New remote checks remain distinct from that local evidence.

The experiment source tree and both build scripts match the immutable production commit. The updated opensource.txt is the only changed asset in the local 39-file reference inventory. Its derived offline runtime release ID is a3b1776ab1f6265879f0dbc5b2444ad725beca246273c4d76b933e45355b5d2b. The old F3.6 source candidate and F3.7 release preflight remain bound to db02adaa34e9bd7739ba5a60acf34c5b9c6048367f105c115fe19787417013c2; they do not attest the new release. Regenerate and review a matching candidate before public promotion. No candidate archive was uploaded.


## Versioned preflight (2026-12-01)

The default preflight now uses the independent [0.3.0 gate](audits/offline-release-gate-unkernel-v0.3.0-261129-61519ce-20261201.json), [candidate index](audits/source-candidate-unkernel-v0.3.0-261129-61519ce-20261201.index.json) and [closure evidence](audits/source-closure-unkernel-v0.3.0-261129-61519ce-20261201.json). Use the explicit historical arguments above for 0.2.0; mixing old and new records fails binding validation. The 0.3.0 physical candidate passed integrity verification, not corresponding-source or publication review. Its preflight returned BLOCKED (exit 2) with seven blocked/not-run gates. No historical rebuild result is a current-version pass. See [migration evidence](source-distribution.md#unkernel-030-source-candidate-migration-2026-12-01).

## Unified Runner gate (2026-12-03)

The [Unified Runner Contract](../runner/contract/contract.md) is the target for subsequent runtime implementation. A complete fixed Module bundle and its source/fixture/dependency/recipe provenance must be included in the corresponding-source gate for the actual release. Historical source candidate evidence remains release-specific. Documentation approval is not implementation acceptance or publication approval; all existing BLOCKED conditions remain.
