"""Linux CLI acceptance against a real solution and a test-only broken fixture."""
import hashlib
import json
from pathlib import Path
import signal
import subprocess
import sys
import time

runner, negative = map(Path, sys.argv[1:])
fixture = runner.with_name("go-errgroup-cancellation-v1.test")
req = dict(run_id="r1", experiment="go-errgroup-cancellation", revision="v1", timeout_ms=60000)
checks = {"TestCancellationPropagates", "TestFirstErrorReturned", "TestAllWorkersExit", "TestParentCancellation", "TestSuccess"}


def line(request):
    return json.dumps(request) + "\n"


def parse(out, terminal, request=req, accepted=True):
    events = [json.loads(s) for s in out.splitlines()]
    expected = ["queued", "running", terminal] if accepted else [terminal]
    assert [e["state"] for e in events] == expected, events
    assert all(e["run_id"] == request["run_id"] for e in events), events
    if accepted:
        assert all(e["experiment"] == request["experiment"] and e["revision"] == request["revision"] for e in events), events
        return events[-1]["result"]
    assert "result" not in events[-1], events
    return None


def invoke(binary, request=req):
    p = subprocess.run([str(binary)], input=line(request), capture_output=True, text=True, timeout=15, check=True)
    assert not p.stderr, p.stderr
    return p.stdout


def report(label, result):
    print(json.dumps({"test": label, "result": result}, ensure_ascii=False), flush=True)


r = parse(invoke(runner), "succeeded")
assert r["exit_code"] == 0 and r["reason"] == "accepted" and not r["output_truncated"], r
assert {c["name"] for c in r["checks"]} == checks and all(c["state"] == "passed" for c in r["checks"]), r
assert r["artifact_sha256"] == hashlib.sha256(fixture.read_bytes()).hexdigest(), r
report("real_solution", r)

for request in (dict(req, revision="v2"), dict(req, experiment="../../bin/sh"), dict(req, command="sh"), dict(req, timeout_ms=999)):
    parse(invoke(runner, request), "failed", request, accepted=False)
report("invalid_request_rejected", "passed")

original = fixture.read_bytes()
try:
    with fixture.open("ab") as f:
        f.write(b"modified")
    r = parse(invoke(runner), "failed")
    assert r["reason"] == "artifact_error" and r["exit_code"] is None, r
    fixture.unlink()
    r = parse(invoke(runner), "failed")
    assert r["reason"] == "artifact_error" and r["exit_code"] is None, r
finally:
    fixture.write_bytes(original)
    fixture.chmod(0o700)
report("tampered_and_missing_artifact_rejected", "passed")

r = parse(invoke(negative, dict(req, timeout_ms=10000)), "failed", dict(req, timeout_ms=10000))
assert r["reason"] == "process_error" and r["exit_code"] == 1, r
assert {c["name"] for c in r["checks"] if c["state"] == "failed"} == checks - {"TestSuccess"}, r
assert [c["name"] for c in r["checks"] if c["state"] == "passed"] == ["TestSuccess"], r
report("real_starter_negative_control", r)

request = dict(req, timeout_ms=1000)
r = parse(invoke(negative, request), "timeout", request)
assert r["reason"] == "deadline_exceeded" and r["exit_code"] == -1, r
report("real_deadline", r)

# Wait for the OS to report a real child, not an arbitrary delay. Polling is
# bounded by a watchdog; the intentionally failing starter keeps it alive.
request = dict(req, timeout_ms=10000)
p = subprocess.Popen([str(negative)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
child = None
try:
    p.stdin.write(line(request))
    p.stdin.close()
    p.stdin = None
    end = time.monotonic() + 2
    while time.monotonic() < end and p.poll() is None:
        for path in Path("/proc").glob("[0-9]*/status"):
            try:
                fields = path.read_text().splitlines()
            except (FileNotFoundError, ProcessLookupError, PermissionError):
                continue
            if any(f.startswith("PPid:") and f.split()[1] == str(p.pid) for f in fields):
                child = int(path.parent.name); break
        if child is not None:
            break
        time.sleep(0.005)
    assert child is not None, "no live child observed"
    p.send_signal(signal.SIGTERM)
    out, err = p.communicate(timeout=10)
    assert p.returncode == 0 and not err, (p.returncode, err)
    r = parse(out, "cancelled", request)
    assert r["reason"] == "cancelled" and r["exit_code"] == -1, r
    assert not Path(f"/proc/{child}").exists(), f"direct child {child} not reaped"
    report("real_signal_cancellation_and_reap", r)
finally:
    if p.poll() is None:
        p.terminate()
        try:
            p.communicate(timeout=5)
        except subprocess.TimeoutExpired:
            p.kill(); p.communicate(timeout=5)
print("CLI acceptance: PASS", flush=True)
