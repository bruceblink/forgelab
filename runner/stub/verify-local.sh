#!/bin/sh
# Trusted developer/CI acceptance, including intentionally broken starter.
set -eu
cd "$(dirname "$0")"
export GOWORK=off GOTOOLCHAIN=local GOPROXY=off GOSUMDB=off GOFLAGS=
export GOOS=linux GOARCH="$(go env GOHOSTARCH)"
[ "$(uname -s)" = Linux ] || { echo 'local runner requires Linux' >&2; exit 1; }
export CGO_ENABLED=1
(cd ../../experiments/go-errgroup-cancellation && go test -mod=vendor -race -count=100 ./...)
go test -race -count=1 ./...
go vet ./...
(cd ../../experiments/go-errgroup-cancellation && go vet -mod=vendor ./...)
runner=$(./build-local.sh)
negative=$(mktemp -d "${TMPDIR:-/tmp}/forgelab-negative.XXXXXXXX")
trap 'rm -rf "$(dirname "$runner")" "$negative"' EXIT
# Test-only bundle: the same acceptance suite is compiled against the starter.
# It is not installed or made available in the production registry.
negative=$(cd "$negative" && pwd -P)
export CGO_ENABLED=0
fixture="$negative/go-errgroup-cancellation-v1.test"
(cd ../../experiments/go-errgroup-cancellation && go test -mod=vendor -tags=negative_control -trimpath -c -o "$fixture" ./starter)
digest=$(sha256sum "$fixture" | cut -d ' ' -f 1)
go build -trimpath -ldflags "-X main.fixtureSHA256=$digest" -o "$negative/runner" .
python3 verify_cli.py "$runner" "$negative/runner"
