# Runner v2 离线制品机制

## 当前 G5.2 双实验注册候选（2026-12-12）

当前构建仍使用唯一 Runner Contract v2。静态 inventory 和离线 Manifest 迁移为 format 3，使用唯一 `runners` 数组绑定全部编译时审核的实验身份、revision、固定 Manifest/完整 Bundle/基础 Module 摘要、Unkernel SDK/Kernel、Go 工具链、可选编辑资源和实际 Worker 文件。固定实验的 editor 为 null；禁止重复身份、跨命名空间拼接及额外文件。按原始字节校验全部制品和静态资源后生成完整离线发行摘要。PR #57 的离线集合及 PR #58 的工作区隔离已验收。本次正式产品候选 catalog 原子绑定 errgroup 与独立固定多包样例；实际候选在隔离 HTTP 环回中完成两次真实离线 Guest 执行、跨实验切换、损坏固定缓存拒绝。本地实测通过，正式 PR/主线复验待完成，不代表部署。浏览器级 Service Worker 更新探测可能不受 context offline 模拟约束；测试在服务端断开所有响应，区分被拒探测与应用资源请求/响应。format 3 是离线/静态清单的破坏性结构版本变更，不改变 Runner Contract v2；新 Worker 拒绝 format 2 及混合 envelope。保留 `forgelab-offline-v2-` 缓存命名空间和原 ledger（它们标识 Runner Contract v2），旧 Worker 仅能服务其自身完整旧发行，不读取旧 F3 或跨版本缓存。任何缺失、摘要错误、超限或版本错配均失败关闭。

安装时验证响应的 MIME、隔离头及有界实际字节；缓存写入使用同一份已验证字节，而非验证后的另一条网络 tee 流。缓存读取再次验证并返回实际已验证字节。修复前在本地 Chromium 的 Unkernel WASM Cache.put 阶段实测 NetworkError，修复后首次损坏安装拒绝、重新安装成功。保留浏览器原生 waiting/activate、最后写入 Manifest marker、当前/上一版本保护和保守回收。缓存回滚为完整发行身份切换，不跨版本取文件。

复跑（Python 3.14.11、Go 1.27.4、Node 24.22.3、pnpm 12.24.0、Chromium 159.0.8154.6）：

```sh
bash scripts/build-browser-assets.sh
cd web
pnpm install --frozen-lockfile
pnpm run build
cd ..
node scripts/prepare-offline-site.mjs web/dist /tmp/forgelab-v2-offline > /tmp/forgelab-v2-inventory.json
bash tests/run-offline-regression.sh web/dist
```

输出路径必须不存在；实际验收使用隔离浏览器与环回服务。三个 test-only 世代使用同一固定 Bundle、不同真实 Worker 文件字节及不同完整发行摘要；只追加不影响语义的注释，不修改真实测试输出。使用实际缓存 Worker 摘要和结构化 v2 结果核验版本，不注入伪造日志。G4 历史本地 HTTP 矩阵已通过；format 3 候选须复跑完整 HTTP 矩阵。PR #57 已通过 format 3 完整 HTTP 矩阵；本次双实验注册候选新增真实离线 Guest 与固定缓存损坏拒绝实测，待正式 CI。旧 format 2 到 format 3 的跨格式实机更新未验证。此前一次重跑因 Chromium ProcessSingleton 的 Unix Socket 路径超限失败；短临时路径重跑完整通过。测试脚本为 Chromium 单独建立短路径临时目录，不改变构建语料目录或系统环境。真实 HTTPS/Pages、鉴权和公开分发仍需独立核查；G4 已正式验收，G5.2 产品 Guest 验收仍待完成。下文 F3 记录为历史证据；其中的旧路径、命令与格式不再作为现行构建入口。

# F3 — Offline artifact protocol

Historical F3.1 introduced a build-time manifest generator only. It does not register a Service Worker, alter the default Vite build, change production settings, or publish an offline site.

After a successful reference build using the pinned Unkernel, Go 1.27.4 and pnpm 12.24.0:

```sh
node scripts/verify-static-site.mjs web/dist > static-site-inventory.json
node scripts/offline-manifest.mjs web/dist > offline-manifest.json
node --test scripts/tests/offline-manifest.test.mjs
```

Keep both outputs outside dist in F3.1. The second command invokes the existing verifier, checks the Go lab manifest and exact ordered chunk closure (including the whole pack digest), then deterministically projects the inventory to browser resources. The SHA-256 of its exact JSON bytes is the release ID. It excludes deployment metadata (_headers), the manifest itself and the generated worker. F3.2 binds the worker template digest, generate the worker and externally inventory the final distribution; there is no self-referential hash. The manifest is not a signature. Maximum file 25 MiB, aggregate 256 MiB, manifest 256 KiB.

Baseline: 327162520cea945689928b519213deb7de8aaaf9; positive CI run 46283528680, artifact 15318913503. The offline prototype previously demonstrated real Guest execution after browser shutdown/offline restart and failed updates; these results are not a claim that this PR enables offline mode.

F3.2: controlled-document gate, release-specific immutable Cache Storage, browser-native waiting/activate, no per-file fallback, conservative cleanup and UI status. F3.3: actual changed runtime versions, multi-tab, interrupted process, missing/cache quota and auth regressions. No production enablement until verification and distribution obligations are satisfied.


## F3.2 — explicit offline artifact

The ordinary Vite build and existing production Pages configuration are unchanged. Build a reference dist with the existing pinned toolchain (including scripts/build-go-lab.sh). Package it separately, using a new output directory and an external audit file:

```sh
node scripts/prepare-offline-site.mjs web/dist web/dist-offline > final-static-site-inventory.json
```

Do not place the audit inventory inside the site. The builder validates source bytes and the copied inventory, replaces the Vite entry with a controlled-document gate, derives the browser manifest (including the worker template digest), generates the worker, revalidates the complete output including the generated files, then renames the staging directory. It rejects an existing output, nested input/output trees, negative control builds and malformed compiler packs. Build output is an opt-in candidate; no production enablement is implied.

First use requires online installation. The bootstrap reloads into a controlled document and only launches the application after a controller status check. Cached static responses are verified on each read; missing or damaged entries fail closed. Navigation queries are retained for authentication callbacks; non-navigation query and Range requests are rejected. Same-origin requests not in the manifest fail closed. Cross-origin authentication is not cached. No offline entitlement, administrator authorization, arbitrary code execution or remote runner is introduced.

The worker stages verified bytes under the manifest digest, writes the marker last, and relies on the browser's waiting/activate boundary (no skipWaiting or clients.claim). The cleanup ledger is not routing authority. Current and previous caches are protected; known retired and incomplete staging caches can be removed under Web Locks. Unknown completed caches are retained conservatively. A rollback requires serving the matching earlier worker; it verifies the previous cache before reactivation. Storage eviction, corrupt ledger and semantic release failure can require online recovery. No unconditional automatic repair or offline arbitrary history selection is promised.

### Real browser reproduction

Use the pinned positive reference build (including the compiler pack). In a Linux test environment with Node.js, Python 3, and Chromium system dependencies installed:

```sh
bash tests/run-offline-regression.sh web/dist
```

The runner creates an isolated temporary tree and browser profiles and removes them on exit. Python Playwright is pinned to 1.65.2; use FORGELAB_TEST_PYTHON and FORGELAB_TEST_CHROMIUM to reuse an existing installation. The fixture generator derives three test-only releases with different manifests and different actual Guest Worker JavaScript bytes at the same URL. A marker appended only to real Guest results proves which worker executed. It does not modify the pinned Unkernel binary, Go 1.27.4 compiler pack, or acceptance checks. These fixtures must never be published. The positive Browser Runtime CI matrix invokes the runner after static inventory verification; the negative-control matrix stays unchanged.

## F3.3 — isolated reliability acceptance

The bootstrap now reports a rejected first install and supports retry on reload; it avoids repeated uncontrolled reloads. A controlled-document status request checks the manifest and all cached assets before the application launches. Cache reads still verify the requested bytes, and missing or corrupted entries fail closed rather than mix versions.

Actual Sprite test using the original positive CI artifact 15318913503 (Chrome for Testing 159.0.8154.6, Playwright 1.65.2):

- First-install corruption rejects the candidate and leaves no launched app; a subsequent online reload succeeds.
- Cold offline browser restart, interrupted download, corrupted compiler chunk, stale manifest and missing isolation header: verified old generation retained.
- Browser quota override scoped to the loopback origin: candidate rejected with only 1 MiB additional quota and current generation retained. This is a browser quota test, not physical disk exhaustion.
- Two live V1 tabs while V2 installs: real V1 Guest completes with V1 Worker marker; V2 activates only after both old tabs close. Distinct same-URL Worker bytes and V2 offline execution verified.
- Real editable Guest runs: five invocations, each Go 1.27.4 compile/link, exit 0, all five acceptance checks passed (12.534, 12.679, 12.762, 13.708, 11.903 seconds). These are one isolated run's observations, not performance targets.
- Verified cached rollback, retired generation cleanup, preservation of test callback navigation query and no same-origin API cache. No live Keystone authentication or entitlement validation.
- Direct test corruption/removal of one cached compiler chunk returns 503, with no network fallback; corrupted cached release refuses app launch after reload. Entry deletion simulates eviction; actual browser eviction policy and full storage loss remain outside the test.
- Actual SIGKILL of a dedicated browser process group while a compiler chunk download is incomplete; offline restart of the same profile runs V1 successfully and online retry activates V2.

The browser test exits nonzero on failed assertions. Its final PASS record includes all release IDs and distinct Worker SHA-256 values. It tests runtime resource version isolation, not different kernel or compiler versions. Real Pages preview, live Keystone auth, browser-specific storage eviction and production distribution/license obligations remain release gates. The default production build and deployment settings remain unchanged; production offline mode is not automatically enabled.


## F3.4 — Pages preview compatibility (2026-11-30)

Production main a1d1d08 and its positive Browser Runtime CI run 46359614614 passed; artifact 15349499073 (ZIP SHA-256 327afbfc9d45ec9916eba460611b32f0eead7812dbe22e26a2e1fdf3a6da2aa0) contained 38 verified files, 46,375,024 bytes. Live production HTTP probes showed / returned 200, /index.html returned 308 to /, and the runtime SDK and toolchain manifest returned 200. Pages serving rules also document HTML canonicalization: https://developers.cloudflare.com/pages/configuration/serving-pages/.

The worker maps only the network request for the logical /index.html key to /. All other resources retain their exact paths, strict redirect rejection and SHA-256 verification. The preview hook finalizes the positive reference dist only when CF_PAGES=1 and CF_PAGES_BRANCH=preview/initial (the existing Pages build allowlist). It is a no-op for main and other branches. It audits a separate candidate before swapping the output directory; the final inventory remains outside the deployed resource tree. No test-only fixtures are published. No change to the Cloudflare project's build command, domain, production environment or preview Access policies is required.

Local HTTPS regression:
```sh
# Linux with Chromium dependencies, OpenSSL and certutil (libnss3-tools).
FORGELAB_TEST_HTTPS=1 bash tests/run-offline-regression.sh web/dist
```
This uses a short-lived CA trusted only by the disposable test browser HOME, with ordinary TLS certificate validation. The loopback server reproduces the Pages HTML redirect; unexpected redirects, bad headers, stale manifest, interrupted/corrupted downloads, quota exhaustion, multi-tab version pinning, rollback, cached resource corruption and SIGKILL recovery remain covered. It is not a real Cloudflare preview end-to-end test.

Access boundary: Cloudflare currently has deny-everyone Access policies for both *.forgelab-11q.pages.dev and forgelab-11q.pages.dev; a real preview probe returned an Access login redirect. Preserve those policies. A protected Pages build can be stored, but browser acceptance at that URL is blocked. Do not enable the production Service Worker until the preview authentication/credentials path and live Keystone entitlement boundary have been verified. The static staging fetch uses credentials:omit; compatibility with a future authenticated Access preview must be evaluated explicitly, rather than assuming an authenticated top-level navigation suffices.

Source-distribution audit remains open. See [F3.4 provenance and release gates](offline-preview.md). A protected build and a local TLS PASS do not establish public distribution compliance.

## Current delivery state (2026-11-30)

F3.1–F3.3 are merged at main a1d1d08; main CI and Browser Runtime passed. Production is online-only. F3.4 and F3.5 are draft PR #12; F3.5 head 819e455 passed both GitHub checks. The successful protected preview deployment c3d31fb is recorded in [Cloudflare](cloudflare.md). F3.6 adds an independent source candidate packager and explicitly rejects its index/parts in the runtime static verifier. The actual partial candidate is bound to the local offline manifest generated from F3.5 CI artifact 15351094589 (PR synthetic merge tree 0915ce8, identical to head 819e455). It is not the live production release or the earlier protected preview release. See [source distribution](source-distribution.md). No source chunks enter runtime Cache Storage, and no source candidate is public. Keep actual Pages/Access, live Keystone and corresponding-source release gates open.


F3.7 extends source audit evidence without changing runtime behavior: byte-identical initramfs/virgl rebuilds, offline Naga rebuild and non-GPU tests, and a fail-closed read-only release preflight. The F3.6 candidate remains partial and no production promotion path is implemented. See [source release gate](source-release-gate.md).

## Unified Runner transition (2026-12-03)

The [Unified Runner Contract](../runner/contract/contract.md) is the sole target design. The F3 records above are historical evidence for the earlier runtime. The single active new release must bind contract_version, manifest_sha256, artifact_sha256, experiment/revision, toolchain and Unkernel identity to the release inventory; verify every byte and activate atomically. No cross-generation resource fallback, no legacy execution or protocol conversion. Historical results remain read-only; draft export and explicit reimport must follow the new allowlist. The existing F3 recovery, storage quota, multi-tab, Access/auth and corresponding-source gates remain in force. Re-run real offline and browser acceptance for the new Module pipeline; none is passed by this documentation update.
