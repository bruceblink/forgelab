#!/bin/sh
# Build a trusted local bundle. Run on a reviewed source tree, never user input.
set -eu
cd "$(dirname "$0")"
[ "$(uname -s)" = Linux ] || { echo 'local runner currently requires Linux' >&2; exit 1; }
export GOWORK=off GOTOOLCHAIN=local GOPROXY=off GOSUMDB=off GOFLAGS= CGO_ENABLED=0
export GOOS=linux GOARCH="$(go env GOHOSTARCH)"
bundle=$(mktemp -d "${TMPDIR:-/tmp}/forgelab-local.XXXXXXXX")
trap 'rm -rf "$bundle"' EXIT HUP INT TERM
bundle=$(cd "$bundle" && pwd -P)
fixture="$bundle/go-errgroup-cancellation-v1.test"
(cd ../../experiments/go-errgroup-cancellation && go test -mod=vendor -trimpath -c -o "$fixture" ./solution)
digest=$(sha256sum "$fixture" | cut -d ' ' -f 1)
go build -trimpath -ldflags "-X main.fixtureSHA256=$digest" -o "$bundle/runner" .
trap - EXIT HUP INT TERM
printf '%s\n' "$bundle/runner"
