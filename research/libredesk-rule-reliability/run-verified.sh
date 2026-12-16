#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
go version
go env GOOS GOARCH CGO_ENABLED GOFLAGS
go mod download
go vet ./...
go test -count=1 -v -timeout=90s ./...
# This test deliberately races direct timer send against close. Keep the
# negative control separate so its expected failure cannot mask other races.
negative=$(mktemp)
trap 'rm -f "$negative"' EXIT
set +e
go test -race -count=1 -v -run '^TestTimerCancelAndClose$' -timeout=30s . > "$negative" 2>&1
rc=$?
set -e
cat "$negative"
if [ "$rc" -eq 0 ] || ! grep -q 'WARNING: DATA RACE' "$negative" || ! grep -q 'FAIL: TestTimerCancelAndClose' "$negative"; then
  echo "negative control did not produce expected race result" >&2
  exit 1
fi
echo "EXPECTED_NEGATIVE_CONTROL_EXIT=$rc"
go test -race -count=5 -skip '^TestTimerCancelAndClose$' -timeout=120s ./...
echo "POSITIVE_RACE_SUITE_PASS"
