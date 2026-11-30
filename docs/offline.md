# F3 — Offline artifact protocol

F3.1 introduces a build-time manifest generator only. It does not register a Service Worker, alter the default Vite build, change production settings, or publish an offline site.

After a successful reference build using the pinned Unkernel, Go 1.27.4 and pnpm 12.24.0:

```sh
node scripts/verify-static-site.mjs web/dist > static-site-inventory.json
node scripts/offline-manifest.mjs web/dist > offline-manifest.json
node --test scripts/tests/offline-manifest.test.mjs
```

Keep both outputs outside dist in F3.1. The second command invokes the existing verifier, checks the Go lab manifest and exact ordered chunk closure (including the whole pack digest), then deterministically projects the inventory to browser resources. The SHA-256 of its exact JSON bytes is the release ID. It excludes deployment metadata (_headers), the manifest itself and the generated worker. F3.2 will bind the worker template digest, generate the worker and externally inventory the final distribution; there is no self-referential hash. The manifest is not a signature. Maximum file 25 MiB, aggregate 256 MiB, manifest 256 KiB.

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
