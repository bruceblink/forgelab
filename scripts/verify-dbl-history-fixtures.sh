#!/usr/bin/env bash
# Developer-only historical WAL reproduction. Uses three existing, clean,
# explicitly pinned source checkouts. Never fetches, deploys, or runs a Guest.
set -euo pipefail
if [[ $# != 3 ]]; then
  echo "usage: bash scripts/verify-dbl-history-fixtures.sh PR19_DIR PR20_DIR STAGE05_DIR" >&2
  exit 2
fi
export GOTOOLCHAIN=local GOWORK=off GOENV=off GOFLAGS='' GOEXPERIMENT='' GOPROXY=off GOSUMDB=off
export GOOS=linux GOARCH=amd64 CGO_ENABLED=0
unset GOARM64 GOROOT
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
[[ "$(go env GOVERSION)" == go1.27.4 ]]
[[ "$(go env GOHOSTOS)/$(go env GOHOSTARCH)" == linux/amd64 ]]
check_source() {
  local p="$1" commit="$2" tree="$3"
  # The shared auditor checks every worktree file against its actual Git blob,
  # including changes hidden by assume-unchanged or ignore configuration.
  python3 -B "$script_dir/audit-g2-source-inventory.py" tree-only "$p" --commit "$commit" --tree "$tree"
}
pr19=$(cd "$1" && pwd -P)
pr20=$(cd "$2" && pwd -P)
stage05=$(cd "$3" && pwd -P)
check_source "$pr19" 28a7f7cac901a5a1837a9d04989c61778ddea09e 4d91bdf8c59550c9b98d53670c0a92c56bc92b1f
check_source "$pr20" 87c5e1b40bfcfed0658e2b63b303c7168ad17428 44552994bffd7896b4ae676f22b256695f5282d9
check_source "$stage05" 7196d7fdfe513368f12ff87266100bc4945d2f73 aa947c406017d8fa637f31b5751331cdb3c1f998
helper="$stage05/stages/stage05/testdata/history_check.go"
printf '%s  %s\n' 990e7a937ac576d9447ae14a8777856c0c439bd243bea9821f57e2ee2d734ce2 "$helper" | sha256sum -c -
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
replay() {
  local name="$1" path="$2" expected_sha="$3" expected_size="$4"
  (
    cd "$path"
    go run -mod=readonly "$helper" generate "$scratch/$name-original.wal"
    go run -mod=readonly "$helper" generate "$scratch/$name-replay.wal"
  )
  cmp "$scratch/$name-original.wal" "$scratch/$name-replay.wal"
  [[ "$(wc -c < "$scratch/$name-original.wal" | tr -d '[:space:]')" == "$expected_size" ]]
  printf '%s  %s\n' "$expected_sha" "$scratch/$name-original.wal" | sha256sum -c -
  cp "$scratch/$name-original.wal" "$scratch/$name-verify.wal"
  (
    cd "$stage05"
    go run -mod=readonly "$helper" verify "$scratch/$name-verify.wal"
  )
  # The verifier is deliberately destructive on its copy, never the input.
  cmp "$scratch/$name-original.wal" "$scratch/$name-replay.wal"
  printf '%s  %s\n' "$expected_sha" "$scratch/$name-original.wal" | sha256sum -c -
  printf 'HISTORICAL WAL PASS %s %s bytes %s\n' "$name" "$expected_size" "$expected_sha"
}
replay pr19 "$pr19" ce3306d62108fee8437329a8e889200c7caf1c5e35caa3ebfe5a77d1a1e46184 2501
replay pr20 "$pr20" b845e2f82982388b7dd59372b9bc1eca959a1e5a73aeaf15949c4867b19abb5a 2475
check_source "$pr19" 28a7f7cac901a5a1837a9d04989c61778ddea09e 4d91bdf8c59550c9b98d53670c0a92c56bc92b1f
check_source "$pr20" 87c5e1b40bfcfed0658e2b63b303c7168ad17428 44552994bffd7896b4ae676f22b256695f5282d9
check_source "$stage05" 7196d7fdfe513368f12ff87266100bc4945d2f73 aa947c406017d8fa637f31b5751331cdb3c1f998
echo "NATIVE HISTORICAL WAL REPRODUCTION PASS (not Guest acceptance)"
