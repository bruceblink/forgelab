#!/usr/bin/env bash
# Test-only; isolated browser profiles and static loopback origin.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIST="$(realpath "${1:-$ROOT/web/dist}")"
BASE="$(mktemp -d)"
# Chromium's Linux ProcessSingleton uses a Unix-domain socket under TMPDIR.
# Keep its temporary root short even if the corpus is on a deep private path.
# This is a disposable test-only path; do not change the caller's environment.
BROWSER_TMP=""
cleanup() {
  rm -rf -- "$BASE"
  if [[ -n "$BROWSER_TMP" ]]; then rm -rf -- "$BROWSER_TMP"; fi
}
trap cleanup EXIT
BROWSER_TMP="$(mktemp -d /tmp/fl-offline.XXXXXXXX)"
cd "$ROOT"
python3 scripts/check-platform-environment.py --profile static
python3 tests/source-candidate.test.py
python3 tests/offline-release-gate.test.py
FORGELAB_REFERENCE_DIST="$DIST" node --test scripts/tests/offline-manifest.test.mjs scripts/tests/browser-notices.test.mjs
FORGELAB_REFERENCE_DIST="$DIST" node --test scripts/tests/pages-preview.test.mjs
node scripts/tests/prepare-offline-fixtures.mjs "$DIST" "$BASE/versions"
PY="${FORGELAB_TEST_PYTHON:-}"
if [[ -z "$PY" ]]; then
  python3 -m venv "$BASE/venv"
  PY="$BASE/venv/bin/python"
  "$PY" -m pip install --disable-pip-version-check playwright==1.65.2
fi
# A caller-supplied Playwright interpreter may not bypass the frozen Python pin.
"$PY" -c 'import sys; from pathlib import Path; sys.exit(0 if sys.version_info.releaselevel == "final" and ".".join(map(str, sys.version_info[:3])) == Path(".python-version").read_text().strip() else "offline Python pin mismatch")'
CHROME="${FORGELAB_TEST_CHROMIUM:-}"
if [[ -z "$CHROME" ]]; then
  "$PY" -m playwright install chromium
  CHROME="$("$PY" -c 'from playwright.sync_api import sync_playwright; p=sync_playwright().start(); print(p.chromium.executable_path); p.stop()')"
fi
TLS_ARGS=()
if [[ "${FORGELAB_TEST_HTTPS:-0}" == "1" ]]; then
  command -v openssl >/dev/null
  command -v certutil >/dev/null
  TLS="$BASE/tls"
  mkdir -m 700 "$TLS"
  openssl req -x509 -newkey rsa:2048 -nodes -days 1 -sha256 -subj '/CN=ForgeLab isolated test CA' \
    -keyout "$TLS/ca.key" -out "$TLS/ca.crt" -addext 'basicConstraints=critical,CA:TRUE' \
    -addext 'keyUsage=critical,keyCertSign,cRLSign' >/dev/null 2>&1
  openssl req -new -newkey rsa:2048 -nodes -subj '/CN=127.0.0.1' \
    -keyout "$TLS/server.key" -out "$TLS/server.csr" >/dev/null 2>&1
  printf 'subjectAltName=IP:127.0.0.1\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n' >"$TLS/ext"
  openssl x509 -req -in "$TLS/server.csr" -CA "$TLS/ca.crt" -CAkey "$TLS/ca.key" \
    -CAcreateserial -days 1 -sha256 -extfile "$TLS/ext" -out "$TLS/server.crt" >/dev/null 2>&1
  # Trust only in a disposable browser HOME; never change the user's trust store.
  export HOME="$TLS/home"
  mkdir -p "$HOME/.pki/nssdb" "$HOME/.local/share/pki/nssdb"
  for DB in "$HOME/.pki/nssdb" "$HOME/.local/share/pki/nssdb"; do
    certutil -N -d "sql:$DB" --empty-password
    certutil -A -d "sql:$DB" -n 'ForgeLab test CA' -t 'C,,' -i "$TLS/ca.crt"
  done
  TLS_ARGS=(--tls-cert "$TLS/server.crt" --tls-key "$TLS/server.key")
fi
TMPDIR="$BROWSER_TMP" "$PY" -u tests/offline-browser.py --versions "$BASE/versions" --chromium "$CHROME" "${TLS_ARGS[@]}"
