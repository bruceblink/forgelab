#!/usr/bin/env bash
# CI-only: artifacts live outside the deployment directory.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
export GOOS=linux GOARCH=arm64 CGO_ENABLED=0 GO111MODULE=off GOWORK=off GOTOOLCHAIN=local GOPROXY=off GOSUMDB=off GOFLAGS=
src="$root/web/tests/browser/fixtures/lifecycle.go"
for mode in busy overflow; do
  go build -trimpath -ldflags "-X main.mode=$mode" -o "$root/web/tests/browser/fixtures/$mode.test" "$src"
done
