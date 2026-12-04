#!/usr/bin/env bash
# Run exactly one fresh isolated trial; build the binary as an ordinary user first.
set -euo pipefail
cd "$(dirname "$0")"
[[ $# == 4 ]] || { echo "usage: sudo bash run.sh tcp|quic baseline|jitter|loss|combined|outage 0s|3s|10s OUTPUT_DIR" >&2; exit 2; }
proto=$1 scenario=$2 idle=$3
case "$proto" in tcp|quic) ;; *) exit 2;; esac
case "$scenario" in baseline|jitter|loss|combined|outage) ;; *) exit 2;; esac
case "$idle" in 0s|3s|10s) ;; *) exit 2;; esac
total=${OVERALL_SECONDS:-45}
[[ "$total" =~ ^[1-9][0-9]{0,2}$ ]] && ((total <= 120)) || { echo "OVERALL_SECONDS must be 1..120" >&2; exit 2; }
[[ $EUID == 0 ]] || { echo "requires Linux root / CAP_NET_ADMIN and namespace management" >&2; exit 2; }
for cmd in ip tc ethtool openssl python3 ping timeout; do command -v "$cmd" >/dev/null; done
bin="$(pwd)/bin/recovery"
[[ -x "$bin" ]] || { echo "build bin/recovery first" >&2; exit 2; }
out=$(realpath -m -- "$4")
mkdir -- "$out" # refuse reuse; parent must already exist
chmod 700 "$out"
C="flc-$$" R="flr-$$" S="fls-$$"
created=() cp="" sp=""
cleanup(){
	local code=$?
	trap - EXIT
	for p in "$cp" "$sp"; do if [[ -n "$p" ]]; then kill "$p" 2>/dev/null || true; wait "$p" 2>/dev/null || true; fi; done
	for ns in "${created[@]}"; do ip netns del "$ns" || code=1; done
	exit "$code"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
for ns in "$C" "$R" "$S"; do ip netns add "$ns"; created+=("$ns"); ip -n "$ns" link set lo up; done
ip -n "$C" link add c0 type veth peer name rc netns "$R"
ip -n "$S" link add s0 type veth peer name rs netns "$R"
ip -n "$C" addr add 10.77.1.2/24 dev c0
ip -n "$R" addr add 10.77.1.1/24 dev rc
ip -n "$R" addr add 10.77.2.1/24 dev rs
ip -n "$S" addr add 10.77.2.2/24 dev s0
for pair in "$C:c0" "$R:rc" "$R:rs" "$S:s0"; do
	ns=${pair%:*}; dev=${pair#*:}
	ip -n "$ns" link set "$dev" mtu 1500 up
	ip netns exec "$ns" ethtool -K "$dev" tso off gso off gro off
done
ip -n "$C" route add 10.77.2.0/24 via 10.77.1.1
ip -n "$S" route add 10.77.1.0/24 via 10.77.2.1
ip netns exec "$R" sysctl -w net.ipv4.ip_forward=1
# No default route and no interface connected to the host or public network.
ip netns exec "$C" ping -c 1 -W 2 10.77.2.2 >"$out/preflight.txt"
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=recovery.lab -addext subjectAltName=DNS:recovery.lab -keyout "$out/key.pem" -out "$out/cert.pem" 2>"$out/cert.log"
chmod 600 "$out/key.pem"
{
	uname -a
	tc -V
	ip -V
	sha256sum "$bin"
	command -v go >/dev/null && go version -m "$bin" || true
	for ns in "$C" "$R" "$S"; do ip -n "$ns" addr; ip -n "$ns" route; done
	ip netns exec "$C" sysctl net.ipv4.tcp_congestion_control net.ipv4.tcp_recovery net.ipv4.tcp_early_retrans || true
} >"$out/environment.txt"
# Optional seed requires kernel/iproute2 support; fail if rejected, never silently fall back.
seed=${NETEM_SEED:-}
if [[ -n "$seed" ]]; then [[ "$seed" =~ ^[0-9]{1,9}$ ]] || exit 2; fi
python3 - "$proto" "$scenario" "$idle" "$seed" "$total" >"$out/config.json" <<'PY'
import json,sys
p,s,i,seed,total=sys.argv[1:]
print(json.dumps(dict(protocol=p,scenario=s,idle=i,seed=seed or None,overall_seconds=int(total),chunk=4096,count=120,gap_ms=25,outage_after_work_seconds=2,outage_seconds=4)))
PY
stamp(){
	python3 - "$1" >>"$out/network.jsonl" <<'PY'
import json,sys,time
print(json.dumps(dict(event=sys.argv[1],unix_ns=time.time_ns())))
PY
}
snapshot(){
	{ echo "snapshot $1"; for dev in rc rs; do ip netns exec "$R" tc -s qdisc show dev "$dev"; done; } >>"$out/qdisc.txt"
}
profile(){
	local name=$1 dev i=0
	local -a args suffix
	case "$name" in
		baseline) args=(delay 40ms);;
		jitter) args=(delay 40ms 30ms distribution uniform);;
		loss) args=(delay 40ms loss random 2%);;
		combined) args=(delay 40ms 30ms distribution uniform loss random 2%);;
		blackhole) args=(delay 40ms loss random 100%);;
	esac
	stamp "profile_${name}_begin"
	for dev in rc rs; do
		suffix=()
		if [[ -n "$seed" ]]; then suffix=(seed "$((10#$seed+i))"); fi
		ip netns exec "$R" tc qdisc replace dev "$dev" root handle 1: netem limit 10000 "${args[@]}" "${suffix[@]}"
		((i+=1))
	done
	stamp "profile_${name}_end"
}
initial=$scenario; [[ $scenario != outage ]] || initial=baseline
profile "$initial"
snapshot initial
ip netns exec "$C" cat /proc/net/netstat >"$out/client-netstat-before.txt"
ip netns exec "$S" cat /proc/net/netstat >"$out/server-netstat-before.txt"
ip netns exec "$S" "$bin" -role server -protocol "$proto" -total "${total}s" -cert "$out/cert.pem" -key "$out/key.pem" -ready "$out/ready" >"$out/server.jsonl" 2>"$out/server.stderr" &
sp=$!
for ((i=0;i<200;i++)); do
	[[ ! -e "$out/ready" ]] || break
	kill -0 "$sp" 2>/dev/null || { echo "server failed"; exit 1; }
	sleep .05
done
[[ -e "$out/ready" ]] || { echo "server readiness timeout"; exit 1; }
ip netns exec "$C" timeout -k 2s "$((total+10))s" "$bin" -role client -protocol "$proto" -total "${total}s" -cert "$out/cert.pem" -idle "$idle" >"$out/client.jsonl" 2>"$out/client.stderr" &
cp=$!
if [[ $scenario == outage ]]; then
	for ((i=0;i<(total+5)*20;i++)); do
		grep -q '"event":"work_start"' "$out/client.jsonl" && break
		kill -0 "$cp" 2>/dev/null || break
		sleep .05
	done
	if grep -q '"event":"work_start"' "$out/client.jsonl"; then
		sleep 2
		if ! grep -q '"event":"task_end"' "$out/client.jsonl"; then
			snapshot before_blackhole
			profile blackhole
			sleep 4
			snapshot blackhole
			profile baseline
			snapshot restored
		else stamp outage_not_applied; fi
	else stamp outage_not_applied; fi
fi
set +e
wait "$cp"
status=$?
set -e
cp=""
printf '%s\n' "$status" >"$out/client.exit"
# Allow the peer a short bounded drain, then close the server before reading logs.
# A deadline exit may intentionally leave the server waiting for an unreceived frame.
for ((i=0;i<20;i++)); do
	kill -0 "$sp" 2>/dev/null || break
	sleep .05
done
if kill -0 "$sp" 2>/dev/null; then
	stamp server_harness_terminated
	kill "$sp" 2>/dev/null || true
fi
set +e
wait "$sp"
server_status=$?
set -e
sp=""
printf '%s\n' "$server_status" >"$out/server.exit"
snapshot final
ip netns exec "$C" cat /proc/net/netstat >"$out/client-netstat-after.txt"
ip netns exec "$S" cat /proc/net/netstat >"$out/server-netstat-after.txt"
# Do not interpret a workload timeout as a harness failure.
case "$status" in 0|3) ;; *) echo "client error (evidence retained): $status" >&2;; esac
python3 analyze.py "$out" >"$out/summary.json"
cat "$out/summary.json"
