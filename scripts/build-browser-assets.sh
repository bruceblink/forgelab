#!/usr/bin/env bash
# Trusted build only; never called in the browser or from a user request.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
[ "$(GOTOOLCHAIN=local go env GOVERSION)" = go1.27.4 ] || { echo "Go 1.27.4 required for matching ARM64 fixtures" >&2; exit 1; }
release=v0.3.0-261129-61519ce
tar_sha=bc59260593b515412e072c9184256b758416d46c17f18609c5090019e2349f5c
kernel_sha=041e9575851adc93bd7f3b99a7e5fb00cc94db88326bff521371262de22270e9
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl --fail --location --retry 3 --proto '=https' \
  "https://github.com/pithings/unkernel/releases/download/$release/unkernel.tgz" -o "$tmp/unkernel.tgz"
printf '%s  %s\n' "$tar_sha" "$tmp/unkernel.tgz" | sha256sum -c -
tar -xzf "$tmp/unkernel.tgz" -C "$tmp"
test -f "$tmp/package/dist/web.mjs"
printf '%s  %s\n' "$kernel_sha" "$tmp/package/dist/unkernel.wasm" | sha256sum -c -
mkdir -p "$tmp/runtime-assets"
export GOWORK=off GOTOOLCHAIN=local GOPROXY=off GOSUMDB=off GOFLAGS= CGO_ENABLED=0 GOOS=linux GOARCH=arm64 GOARM64=v8.0
cd "$root/experiments/go-errgroup-cancellation"
case "${FORGELAB_NEGATIVE_CONTROL:-0}" in
  0) mode=reference; go test -mod=vendor -trimpath -c -o "$tmp/runtime-assets/fixture.test" ./solution ;;
  1) mode=negative_control; go test -mod=vendor -tags=negative_control -trimpath -c -o "$tmp/runtime-assets/fixture.test" ./starter ;;
  *) echo "invalid test build mode" >&2; exit 1 ;;
esac
digest=$(sha256sum "$tmp/runtime-assets/fixture.test" | cut -d ' ' -f 1)
printf '{"experiment":"go-errgroup-cancellation","revision":"v1","arch":"linux/arm64","go":"go1.27.4","unkernel":"%s","kernel_sha256":"%s","artifact_sha256":"%s","build_mode":"%s"}\n' "$release" "$kernel_sha" "$digest" "$mode" > "$tmp/runtime-assets/manifest.json"
mkdir -p "$root/web/public/vendor"
rm -rf "$root/web/public/vendor/unkernel" "$root/web/public/runtime-assets"
cp -a "$tmp/package/dist" "$root/web/public/vendor/unkernel"
for name in LICENSE LICENSE-MIT THIRD-PARTY.md; do
  test -f "$tmp/package/$name"; cp "$tmp/package/$name" "$root/web/public/vendor/unkernel/"
done
cp -a "$tmp/runtime-assets" "$root/web/public/runtime-assets"
# Public asset limit for Cloudflare Pages / Workers Static Assets.
if find "$root/web/public" -type f -size +26214400c -print -quit | grep -q .; then
  echo "static asset exceeds 25 MiB" >&2; exit 1
fi
