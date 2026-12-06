"""Negative tests against actual archived smoke evidence."""
import json
import tempfile
import unittest
from pathlib import Path

from verify import verify, verify_guest

EVIDENCE = Path(__file__).resolve().parent / "evidence" / "2026-12-06-smoke"


class EvidenceTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.log = (EVIDENCE / "guest-probe.log").read_bytes()

    def mutate_trial(self, update):
        lines = self.log.decode().splitlines(keepends=True)
        for i, line in enumerate(lines):
            if line.startswith("DBR01_TRIAL "):
                t = json.loads(line.removeprefix("DBR01_TRIAL "))
                update(t)
                lines[i] = "DBR01_TRIAL " + json.dumps(t, separators=(",", ":")) + "\n"
                return "".join(lines).encode()
        raise AssertionError("no trial")

    def test_original(self):
        result = verify_guest(EVIDENCE)
        self.assertFalse(result["formal_accepted"])
        self.assertEqual(len(result["trials"]), 6)
        self.assertEqual(sum(t["offered"] for t in result["trials"]), 216)

    def test_missing_trial(self):
        lines = self.log.splitlines(keepends=True)
        index = next(i for i, line in enumerate(lines) if line.startswith(b"DBR01_TRIAL "))
        with self.assertRaises(ValueError):
            verify(b"".join(lines[:index] + lines[index+1:]), True)

    def test_duplicate_trial(self):
        line = next(x for x in self.log.splitlines(keepends=True) if x.startswith(b"DBR01_TRIAL "))
        with self.assertRaises(ValueError):
            verify(self.log + line, True)

    def test_mixed_architecture(self):
        with self.assertRaises(ValueError):
            verify(self.mutate_trial(lambda t: t.update(arch="amd64")), True)

    def test_wrong_sqlite_source_id(self):
        with self.assertRaises(ValueError):
            verify(self.mutate_trial(lambda t: t.update(source_id="unexpected")), True)

    def test_duplicate_request(self):
        with self.assertRaises(ValueError):
            verify(self.mutate_trial(lambda t: t["requests"][1].update(id=1)), True)

    def test_wrong_terminal_state(self):
        with self.assertRaises(ValueError):
            verify(self.mutate_trial(lambda t: t["requests"][0].update(status="rejected_full")), True)

    def test_bad_queue_bound(self):
        with self.assertRaises(ValueError):
            verify(self.mutate_trial(lambda t: t.update(queue_peak_observed=9)), True)

    def test_wrong_member(self):
        with self.assertRaises(ValueError):
            verify(self.mutate_trial(lambda t: t["transactions"][0]["members"].append(99)), True)

    def test_wrong_row_count(self):
        with self.assertRaises(ValueError):
            verify(self.mutate_trial(lambda t: t.update(rows=t["rows"] + 1)), True)

    def test_failed_test(self):
        with self.assertRaises(ValueError):
            verify(self.log.replace(b"--- PASS: TestDBR01Atomicity", b"--- FAIL: TestDBR01Atomicity"), True)

    def test_output_limit(self):
        with self.assertRaises(ValueError):
            verify(self.log + b" " * 65536, True)

    def test_guest_report_mismatch(self):
        with tempfile.TemporaryDirectory() as tmp:
            d = Path(tmp)
            for name in ("guest-probe.log", "fixture.sha256"):
                (d / name).write_bytes((EVIDENCE / name).read_bytes())
            original = json.loads((EVIDENCE / "report.json").read_text())
            for key, value in [("exit_code", 1), ("output_truncated", True),
                               ("guest_binary_sha256", "0" * 64), ("stdout", "")]:
                with self.subTest(key=key):
                    report = dict(original)
                    report[key] = value
                    (d / "report.json").write_text(json.dumps(report))
                    with self.assertRaises(ValueError):
                        verify_guest(d)


if __name__ == "__main__":
    unittest.main()
