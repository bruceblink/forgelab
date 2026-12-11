#!/usr/bin/env bash
# Trusted build only. One verified v2 candidate; no precompiled experiment or fallback.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
[ "$(GOTOOLCHAIN=local go env GOVERSION)" = go1.27.4 ] || { echo "Go 1.27.4 required" >&2; exit 1; }
release=v0.3.0-261129-61519ce
tar_sha=bc59260593b515412e072c9184256b758416d46c17f18609c5090019e2349f5c
kernel_sha=041e9575851adc93bd7f3b99a7e5fb00cc94db88326bff521371262de22270e9
sha=3392582988a273a87ab5043ee1b2c9c17a2c3c00580bf9326c47a2e0aaaeac92
dependency_sha=20b01085240e661bffc7f59383f21b90f112d669784220c6e59c801243216d22
cd "$root"
python3 scripts/check-platform-environment.py --profile review
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
umask 077
input(){
  local local_path="$1" url="$2" expected="$3" output="$4"
  if [[ -n "$local_path" ]]; then
    test -f "$local_path" && test ! -L "$local_path"
    cp -- "$local_path" "$output"
  else
    curl --fail --location --retry 3 --proto '=https' --proto-redir '=https' "$url" -o "$output"
  fi
  printf '%s  %s\n' "$expected" "$output" | sha256sum -c -
}
input "${FORGELAB_UNKERNEL_ARCHIVE:-}" "https://github.com/pithings/unkernel/releases/download/$release/unkernel.tgz" "$tar_sha" "$tmp/unkernel.tgz"
input "${FORGELAB_GO_ARM64_ARCHIVE:-}" "https://go.dev/dl/go1.27.4.linux-arm64.tar.gz" "$sha" "$tmp/go.tar.gz"
input "${FORGELAB_X_SYNC_ARCHIVE:-}" "https://proxy.golang.org/golang.org/x/sync/@v/v0.7.0.zip" "$dependency_sha" "$tmp/x-sync.zip"
tar -xzf "$tmp/unkernel.tgz" -C "$tmp"
test -f "$tmp/package/dist/web.mjs"
printf '%s  %s\n' "$kernel_sha" "$tmp/package/dist/unkernel.wasm" | sha256sum -c -
for name in LICENSE LICENSE-MIT THIRD-PARTY.md; do
  test -f "$tmp/package/$name"; cp "$tmp/package/$name" "$tmp/package/dist/"
done
export GOOS=linux GOARCH=arm64 GOARM64=v8.0 CGO_ENABLED=0 GOWORK=off GOTOOLCHAIN=local GOPROXY=off GOSUMDB=off GOFLAGS=
if [[ -n "${FORGELAB_G4_CORPUS:-}" ]]; then
  corpus="$FORGELAB_G4_CORPUS"
  selection=()
else
  corpus="$tmp/corpus"
  selection=(--product-only)
fi
python3 -B runner/builder/reviewed_inputs.py "$tmp/go.tar.gz" "$tmp/x-sync.zip" "$corpus" "${selection[@]}"
# The full existing CI corpus includes both reviewed candidates. Exercise
# the same private multi-asset staging/verifier before installing the
# still-single product authority; no extra corpus or execution backend.
if [[ -n "${FORGELAB_G4_CORPUS:-}" ]]; then
  node --test scripts/tests/g5-multi-assets.test.mjs
fi
node scripts/stage-runner-assets.mjs "$corpus" "$tmp/stage"
python3 -B scripts/install-runner-assets.py "$tmp/stage" "$tmp/package/dist" "$tmp/go.tar.gz" "$tmp/x-sync.zip"
if find "$root/web/public" -type f -size +26214400c -print -quit | grep -q .; then
  echo "static asset exceeds 25 MiB" >&2; exit 1
fi
