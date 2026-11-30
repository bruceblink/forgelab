#!/usr/bin/env bash
# Test-only; isolated browser profiles and static loopback origin.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIST="$(realpath "${1:-$ROOT/web/dist}")"
BASE="$(mktemp -d)"
trap 'rm -rf "$BASE"' EXIT
cd "$ROOT"
node --test scripts/tests/offline-manifest.test.mjs
node scripts/tests/prepare-offline-fixtures.mjs "$DIST" "$BASE/versions"
PY="${FORGELAB_TEST_PYTHON:-}"
if [[ -z "$PY" ]]; then
  python3 -m venv "$BASE/venv"
  PY="$BASE/venv/bin/python"
  "$PY" -m pip install --disable-pip-version-check playwright==1.65.2
fi
CHROME="${FORGELAB_TEST_CHROMIUM:-}"
if [[ -z "$CHROME" ]]; then
  "$PY" -m playwright install chromium
  CHROME="$("$PY" -c 'from playwright.sync_api import sync_playwright; p=sync_playwright().start(); print(p.chromium.executable_path); p.stop()')"
fi
"$PY" -u tests/offline-browser.py --versions "$BASE/versions" --chromium "$CHROME"
