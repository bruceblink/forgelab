#!/usr/bin/env bash
# Build-time only. Guest compile and link execute in the browser.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
[ "$(GOTOOLCHAIN=local go env GOVERSION)" = go1.27.4 ] || { echo "Go 1.27.4 required for matching package archives" >&2; exit 1; }
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
sha=3392582988a273a87ab5043ee1b2c9c17a2c3c00580bf9326c47a2e0aaaeac92
curl --fail --location --retry 3 --proto '=https' https://go.dev/dl/go1.27.4.linux-arm64.tar.gz -o "$tmp/go.tar.gz"
printf '%s  %s\n' "$sha" "$tmp/go.tar.gz" | sha256sum -c -
tar -xzf "$tmp/go.tar.gz" -C "$tmp" go/pkg/tool/linux_arm64/compile go/pkg/tool/linux_arm64/link go/LICENSE go/PATENTS go/VERSION
export GOOS=linux GOARCH=arm64 GOARM64=v8.0 CGO_ENABLED=0 GOWORK=off GOTOOLCHAIN=local GOPROXY=off GOSUMDB=off GOFLAGS=
cd "$root/experiments/go-errgroup-cancellation"
go list -mod=vendor -trimpath -tags=negative_control -deps -test -export -json ./starter ./solution > "$tmp/deps.json"
python3 "$root/scripts/build-go-lab.py" "$tmp" "$PWD" "$root/web/public/go-lab"
