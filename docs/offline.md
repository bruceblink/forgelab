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

Use a positive CI dist. Build three independent source copies with distinct HTML test tags (not separate Go/kernel versions), then run the isolated browser test:

```sh
BASE=$(mktemp -d)
for v in v1 v2 v3; do
  cp -a web/dist "$BASE/source-$v"
  sed -i "s@</head>@<meta name=\"forgelab-f3-test-tag\" content=\"$v\"></head>@" "$BASE/source-$v/index.html"
  node scripts/prepare-offline-site.mjs "$BASE/source-$v" "$BASE/$v" > "$BASE/inventory-$v.json"
done
python3 -m venv "$BASE/venv"
"$BASE/venv/bin/pip" install playwright==1.65.2
"$BASE/venv/bin/python" -m playwright install --with-deps chromium
CHROME=$(find "$HOME/.cache/ms-playwright" -path '*/chrome-linux64/chrome' | head -1)
"$BASE/venv/bin/python" -u tests/offline-browser.py --versions "$BASE" --chromium "$CHROME"
```

Actual isolated Sprite test (Chrome for Testing 159.0.8154.6, Python Playwright 1.65.2, original CI artifact 15318913503): browser cold offline restart, actual editable Guest compile/link + five checks (12.045 s), truncated HTTP response, corrupted compiler chunk, second offline Guest run (12.349 s), waiting/activation, rollback with cached compiler pack, and retired-cache cleanup passed. Three releases differ in HTML and manifests, not runtime bytes. This is not a production Pages verification.

Remaining F3.3 gates: multi-tab runs and waiting, actual changed worker/runtime bytes, forced process interruption, quota/eviction, stale CDN resources, auth and production preview. Keep automatic production enablement disabled until those gates and distribution obligations are evaluated.
