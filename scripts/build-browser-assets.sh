#!/usr/bin/env bash
# Trusted build only. One reviewed product asset set; no precompiled experiment or fallback.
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
else
  corpus="$tmp/corpus"
fi
if [[ -n "${FORGELAB_G5_STAGE01_CHECKOUT:-}" ]]; then
  stage01_checkout="$FORGELAB_G5_STAGE01_CHECKOUT"
else
  stage01_checkout="$tmp/go-sqldb-stage01"
  git init --quiet "$stage01_checkout"
  git -C "$stage01_checkout" fetch --quiet --no-tags --depth=1 \
    https://github.com/bruceblink/go-sqldb.git \
    66c799227429ca9b52a291413614dd8b79a61bf1
  git -C "$stage01_checkout" checkout --quiet --detach FETCH_HEAD
fi
# All product builds must reconstruct the same four reviewed snapshots.
if [[ -n "${FORGELAB_G5_STAGE05_CHECKOUT:-}" ]]; then
  stage05_checkout="$FORGELAB_G5_STAGE05_CHECKOUT"
else
  stage05_checkout="$tmp/go-sqldb-stage05"
  git init --quiet "$stage05_checkout"
  git -C "$stage05_checkout" fetch --quiet --no-tags --depth=1 \
    https://github.com/bruceblink/go-sqldb.git \
    7196d7fdfe513368f12ff87266100bc4945d2f73
  git -C "$stage05_checkout" checkout --quiet --detach FETCH_HEAD
fi
python3 -B runner/builder/reviewed_inputs.py "$tmp/go.tar.gz" "$tmp/x-sync.zip" "$corpus" \
  --stage01-checkout "$stage01_checkout" --stage05-checkout "$stage05_checkout"
# Both builds generate the same reviewed product set. The positive CI
# job additionally exercises its asset-set regression before installation.
if [[ -n "${FORGELAB_G4_CORPUS:-}" ]]; then
  node --test scripts/tests/g5-multi-assets.test.mjs
fi
node scripts/stage-runner-assets.mjs "$corpus" "$tmp/stage"
python3 -B scripts/install-runner-assets.py "$tmp/stage" "$tmp/package/dist" "$tmp/go.tar.gz" "$tmp/x-sync.zip"
if find "$root/web/public" -type f -size +26214400c -print -quit | grep -q .; then
  echo "static asset exceeds 25 MiB" >&2; exit 1
fi
