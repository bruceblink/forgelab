#!/usr/bin/env bash
# Trusted build only; Guest execution is handled by the shared diagnostic.
set -euo pipefail
[[ $# == 1 ]] || { echo 'usage: ./prepare.sh NEW_PREPARED_DIRECTORY' >&2; exit 2; }
out=$(realpath -m -- "$1")
[[ ! -e "$out" ]] || { echo 'output already exists' >&2; exit 2; }
cd -- "$(dirname -- "$0")"
mkdir -p -- "$out"
export GOTOOLCHAIN=local GOWORK=off GOENV=off GOFLAGS='' CGO_ENABLED=0
export GOOS=linux GOARCH=arm64 GOARM64=v8.0 GOMAXPROCS=1 GOEXPERIMENT=''
export GOPROXY=https://proxy.golang.org GOSUMDB=sum.golang.org GOPRIVATE='' GONOSUMDB='' GONOPROXY=''
unset MODERNC_SQLITE_OFD_LOCK
[[ $(go env GOVERSION) == go1.27.4 ]]
sha256sum go.mod go.sum > "$out/lock.sha256"
go mod download all
go mod tidy -diff
go mod verify
sha256sum -c "$out/lock.sha256"
[[ $(go list -mod=readonly -m -f '{{.Version}}' modernc.org/sqlite) == v1.61.1 ]]
[[ $(go list -mod=readonly -m -f '{{.Version}}' modernc.org/libc) == v1.79.0 ]]
replacements=$(go list -mod=readonly -m -f '{{if .Replace}}{{.Path}}{{end}}' all)
if grep -q '[^[:space:]]' <<< "$replacements"; then exit 1; fi
go list -mod=readonly -m -json all > "$out/modules.json"
go mod graph > "$out/module-graph.txt"
go env -json GOVERSION GOOS GOARCH GOARM64 CGO_ENABLED > "$out/go-environment.json"
GOPROXY=off go vet -mod=readonly ./...
GOPROXY=off go test -mod=readonly -trimpath -buildvcs=false -c -o "$out/fixture.test" .
go version -m "$out/fixture.test" > "$out/buildinfo.txt"
sha256sum go.mod go.sum trial.go trial_test.go prepare.sh diagnose.sh verify.py \
  ../guest-admission/diagnostic/{driver.py,probe.mjs,index.html} > "$out/source.sha256"
sha256sum -c "$out/lock.sha256"
(cd "$out" && sha256sum fixture.test lock.sha256 source.sha256 modules.json module-graph.txt go-environment.json buildinfo.txt > SHA256SUMS)
echo 'DBR-01 ARM64 developer diagnostic prepared; not formal Runner acceptance.'
