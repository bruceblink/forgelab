import json
import tempfile
import unittest
from pathlib import Path

from formal import classify_exit, trial_matrix, validate_evidence


class FormalRunnerTests(unittest.TestCase):
    def test_matrix_is_deterministic_and_has_600_trials(self):
        first = trial_matrix(20, 20261204)
        second = trial_matrix(20, 20261204)
        self.assertEqual(first, second)
        self.assertEqual(len(first), 600)
        self.assertEqual({row["index"] for row in first}, set(range(1, 601)))

    def test_failure_classification(self):
        self.assertEqual(classify_exit(0, True), "completed")
        self.assertEqual(classify_exit(3, True), "deadline_or_progress_timeout")
        self.assertEqual(classify_exit(1, True), "transport_or_protocol_error")
        self.assertEqual(classify_exit(0, False), "evidence_invalid")
        self.assertEqual(classify_exit(None, False, planned=True), "planned")

    def test_evidence_requires_valid_summary_and_jsonl(self):
        expected = {"protocol": "tcp", "scenario": "baseline", "idle": "0s"}
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory)
            for name in ("config.json", "summary.json"):
                (path / name).write_text("{}")
            for name in ("client.jsonl", "server.jsonl", "network.jsonl"):
                (path / name).write_text("{}\n")
            (path / "client.exit").write_text("0\n")
            (path / "server.exit").write_text("0\n")
            (path / "config.json").write_text(json.dumps(expected))
            (path / "summary.json").write_text(json.dumps({"valid": True}))
            ok, reason = validate_evidence(path, expected)
            self.assertTrue(ok, reason)
            (path / "client.jsonl").write_text("{broken\n")
            ok, reason = validate_evidence(path, expected)
            self.assertFalse(ok)
            self.assertIn("client.jsonl", reason)


if __name__ == "__main__":
    unittest.main()
