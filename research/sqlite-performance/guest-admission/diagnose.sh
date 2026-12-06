#!/usr/bin/env bash
# Trusted developer diagnostic, not the public Runner or formal v2 acceptance.
set -euo pipefail
[[ $# == 2 ]] || { echo 'usage: ./diagnose.sh PREPARED_DIRECTORY NEW_DIAGNOSTIC_DIRECTORY' >&2; exit 2; }
prepared=$(realpath -e -- "$1")
out=$(realpath -m -- "$2")
root=$(cd -- "$(dirname -- "$0")" && pwd)
python=${PYTHON:-python3}
"$python" -c 'import playwright'
[[ ! -e "$out" ]] || { echo 'diagnostic directory already exists' >&2; exit 2; }
(cd "$prepared" && sha256sum -c SHA256SUMS)
(cd "$root" && sha256sum -c "$prepared/module-source.sha256")
mkdir -p -- "$out"
cp "$root"/diagnostic/{driver.py,probe.mjs,index.html} "$out/"
cp "$prepared/sqlite-guest-admission.test" "$out/fixture.test"
sha256sum "$out/fixture.test" | cut -d' ' -f1 > "$out/fixture.sha256"
release=v0.3.0-261129-61519ce
curl --fail --silent --show-error --location --retry 2 --proto '=https' \
  "https://github.com/pithings/unkernel/releases/download/$release/unkernel.tgz" -o "$out/unkernel.tgz"
(cd "$out" && printf '%s  %s\n' bc59260593b515412e072c9184256b758416d46c17f18609c5090019e2349f5c unkernel.tgz | sha256sum -c -)
mkdir "$out/sdk-unpacked"
tar -xzf "$out/unkernel.tgz" -C "$out/sdk-unpacked"
(cd "$out/sdk-unpacked/package/dist" && printf '%s  %s\n' 041e9575851adc93bd7f3b99a7e5fb00cc94db88326bff521371262de22270e9 unkernel.wasm | sha256sum -c -)
ln -s sdk-unpacked/package/dist "$out/sdk"
"$python" "$out/driver.py" "$out"
"$python" - "$out" <<'PY'
import json, pathlib, sys
out = pathlib.Path(sys.argv[1])
r = json.loads((out / 'report.json').read_text())
expected = (out / 'fixture.sha256').read_text().strip()
if not (
    r.get('scope') == 'developer-diagnostic-only'
    and r.get('kernel_release') == 'v0.3.0-261129-61519ce'
    and r.get('kernel_sha256') == '041e9575851adc93bd7f3b99a7e5fb00cc94db88326bff521371262de22270e9'
    and r.get('binary_sha256') == expected == r.get('guest_binary_sha256')
    and r.get('support', {}).get('ok') is True
    and r.get('exit_code') == 0 and r.get('end', {}).get('type') == 'exit'
    and r.get('end', {}).get('code') == 0 and r.get('output_truncated') is False
    and r.get('guest_stop', {}).get('kind') == 'stopped'
    and r.get('guest_stop', {}).get('code') == 0 and not r.get('errors')
    and (out / 'guest-probe.log').read_text() == r.get('stdout', '') + r.get('stderr', '')
):
    raise SystemExit('BLOCKED: diagnostic execution evidence incomplete or failed')
PY
"$python" "$root/verify-log.py" "$out/guest-probe.log" --exit-code 0 --guest-candidate | tee "$out/verified.json"
(cd "$out" && sha256sum fixture.sha256 report.json guest-probe.log verified.json > SHA256SUMS)
echo 'Guest diagnostic passed; formal Runner v2 acceptance remains blocked.'
