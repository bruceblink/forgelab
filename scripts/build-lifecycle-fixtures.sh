#!/usr/bin/env bash
# CI-only: artifacts live outside the deployment directory.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
[ "$(GOTOOLCHAIN=local go env GOVERSION)" = go1.27.4 ] || { echo "Go 1.27.4 required for matching ARM64 fixtures" >&2; exit 1; }
export GOOS=linux GOARCH=arm64 GOARM64=v8.0 CGO_ENABLED=0 GO111MODULE=off GOWORK=off GOTOOLCHAIN=local GOPROXY=off GOSUMDB=off GOFLAGS=
src="$root/web/tests/browser/fixtures/lifecycle.go"
for mode in busy overflow; do
  go build -trimpath -ldflags "-X main.mode=$mode" -o "$root/web/tests/browser/fixtures/$mode.test" "$src"
done
