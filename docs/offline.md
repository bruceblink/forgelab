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
