#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
TARGET="${1:?usage: run-upstream.sh path-to-disposable-pinned-checkout}"
cd "$TARGET"
test "$(git rev-parse HEAD)" = "554b77bd6125e83a8262c7ad49a5ab506b0b7b3a"
# Refuse to overwrite a preexisting file. Git checkout is otherwise untouched.
test ! -e internal/automation/reliability_research_test.go
cp "$ROOT/reliability_research_test.go.txt" internal/automation/reliability_research_test.go
trap 'rm -f internal/automation/reliability_research_test.go' EXIT
go version
go test -count=1 -v -run '^TestResearchPinned' -timeout=90s ./internal/automation
go test -race -count=3 -run '^TestResearchPinned' -timeout=120s ./internal/automation
