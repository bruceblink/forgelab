#!/usr/bin/env bash
# Trusted build environment ONLY. Never run inside a user Guest.
set -euo pipefail
[[ $# == 1 ]] || { echo 'usage: ./prepare.sh NEW_EVIDENCE_DIRECTORY' >&2; exit 2; }
out=$(realpath -m -- "$1")
[[ ! -e "$out" ]] || { echo 'evidence directory already exists' >&2; exit 2; }
mkdir -p -- "$out"
cd -- "$(dirname -- "$0")"
exec > >(tee "$out/prepare.log") 2>&1
trap 'rc=$?; printf "{\"exit_code\":%s,\"scope\":\"trusted-build-preparation-only\"}\n" "$rc" > "$out/prepare-status.json"' EXIT
export GOTOOLCHAIN=local GOWORK=off GOFLAGS='' GOENV=off CGO_ENABLED=0
export GOOS=linux GOARCH=arm64 GOARM64=v8.0 GOMAXPROCS=1
export GOPROXY=https://proxy.golang.org GOSUMDB=sum.golang.org GOPRIVATE='' GONOSUMDB='' GONOPROXY=''
export GOEXPERIMENT=''
unset FL_SQLITE_ADMISSION_CHILD FL_SQLITE_ADMISSION_PATH MODERNC_SQLITE_OFD_LOCK
go version
[[ $(go env GOVERSION) == go1.27.4 ]] || { echo 'BLOCKED: Go 1.27.4 is required'; exit 1; }
[[ $(git hash-object upstream/driver.go.mod) == 8570e77e9af13763051f97fc55e8f600b7c3ac8f ]]
[[ $(git hash-object upstream/driver.go.sum) == d2d95f9d2b0d276f856c1912d944aff64f23639f ]]
# The checked-in lock includes the actual driver checksums. Never silently
# regenerate it during preparation. Review dependency changes separately.
test -s go.sum
sha256sum go.mod go.sum > "$out/lock.sha256"
go mod tidy -diff
[[ $(go list -mod=readonly -m -f '{{.Version}}' modernc.org/sqlite) == v1.61.1 ]]
[[ $(go list -mod=readonly -m -f '{{.Version}}' modernc.org/libc) == v1.79.0 ]]
# Reject any replacements in the resolved graph.
replacements=$(go list -mod=readonly -m -f '{{if .Replace}}{{.Path}}{{end}}' all)
if grep -q '[^[:space:]]' <<< "$replacements"; then
  echo 'BLOCKED: module replacement present'; exit 1
fi
grep -Eq '^modernc.org/sqlite v1\.61\.1 h1:' go.sum
grep -Eq '^modernc.org/sqlite v1\.61\.1/go.mod h1:' go.sum
go mod download -json all > "$out/module-download.json"
go mod verify
sha256sum -c "$out/lock.sha256"
go list -mod=readonly -m -json all > "$out/modules.json"
go mod graph > "$out/module-graph.txt"
go list -mod=readonly -deps -test -json ./... > "$out/packages-linux-arm64.json"
go env -json GOVERSION GOOS GOARCH GOARM64 CGO_ENABLED GOPROXY GOSUMDB > "$out/go-environment.json"
cp go.mod go.sum checks.txt "$out/"
# Diagnostic only. Official acceptance requires the actual module be compiled
# and linked in the Unkernel Guest according to the unified Runner Contract.
GOPROXY=off go test -mod=readonly -trimpath -buildvcs=false -c -o "$out/sqlite-guest-admission.test" .
go version -m "$out/sqlite-guest-admission.test" > "$out/test-binary-buildinfo.txt"
sha256sum admission.go driver.go harness_test.go platform_linux_test.go sqlite_test.go go.mod go.sum checks.txt > "$out/module-source.sha256"
(cd "$out" && sha256sum checks.txt go.mod go.sum module-download.json modules.json module-graph.txt packages-linux-arm64.json go-environment.json sqlite-guest-admission.test test-binary-buildinfo.txt module-source.sha256 > SHA256SUMS)
sha256sum -c "$out/lock.sha256"
echo 'PREPARED diagnostic artifact; NOT Guest acceptance. Review dependency graph, provenance, licenses and resource budgets before registration.'
