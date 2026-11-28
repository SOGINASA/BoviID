"""Synthetic transport contracts, not customer records or treatment advice."""

from copy import deepcopy
import json
from pathlib import Path
import sys
import threading
import unittest
import urllib.error
import urllib.request

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from boviid_ml.integration import evaluate_snapshot
from boviid_ml.service import MAX_BODY, make_server


TOKEN = "test-only-service-token-0123456789abcdef"


def snapshot(events=()):
    return {"contract_version": 1, "as_of": "2026-10-31", "animals": [{"id": "a1"}], "events": list(events)}


def event(rid, kind, day, **payload):
    return {"id": rid, "animal_id": "a1", "type": kind, "event_date": day, "payload": payload}


def signal(result, rule):
    return next(s for s in result["signals"] if s["rule"] == rule)


class SnapshotTests(unittest.TestCase):
    def test_empty_herd_and_missing_history_are_distinct(self):
        empty = snapshot()
        empty["animals"] = []
        self.assertEqual(evaluate_snapshot(empty)["signals"], [])
        result = evaluate_snapshot(snapshot())
        self.assertEqual(len(result["signals"]), 4)
        self.assertTrue(all(s["state"] == "insufficient_data" for s in result["signals"]))
        self.assertEqual(result["task_proposals"], [])
        self.assertFalse(result["tasks_persisted"])
        self.assertIn("not_connected", result["milk_state"])

    def test_live_rules_and_proposals_preserve_evidence(self):
        result = evaluate_snapshot(snapshot([
            event("m1", "milk_test", "2026-09-20", scc_k="250", days_in_milk=30),
            event("m2", "milk_test", "2026-10-20", scc_k=350, days_in_milk=60),
            event("i1", "insemination", "2026-09-25"),
        ]))
        self.assertEqual(signal(result, "high_scc")["reason_codes"], ("consecutive_elevated_scc",))
        self.assertEqual(signal(result, "pregnancy_check")["state"], "attention")
        self.assertEqual({t["kind"] for t in result["task_proposals"]}, {"high_scc", "pregnancy_check"})
        second = evaluate_snapshot(snapshot([
            event("m1", "milk_test", "2026-09-20", scc_k=250, dim=30),
            event("m2", "milk_test", "2026-10-20", scc_k=350, dim=60),
            event("i1", "insemination", "2026-09-25"),
        ]))
        self.assertEqual([t["id"] for t in result["task_proposals"]], [t["id"] for t in second["task_proposals"]])

    def test_suspect_or_missing_test_breaks_scc_sequence(self):
        for missing in ({"suspect": True, "scc_k": 500}, {}):
            result = evaluate_snapshot(snapshot([
                event("m1", "milk_test", "2026-09-20", scc_k=250, dim=1),
                event("m2", "milk_test", "2026-10-10", **missing),
                event("m3", "milk_test", "2026-10-20", scc_k=300, dim=31),
            ]))
            self.assertFalse(signal(result, "high_scc")["details"]["persistent_pattern_confirmed"])
            self.assertIn("missing_scc_breaks_sequence", signal(result, "high_scc")["reason_codes"])

    def test_calving_resets_reproduction_and_scc_cycles(self):
        result = evaluate_snapshot(snapshot([
            event("i1", "insemination", "2026-01-01", check_date="2026-02-10", check_result="pregnant"),
            event("c1", "calving", "2026-10-01"),
            event("m1", "milk_test", "2026-09-20", scc_k=300, dim=250),
            event("m2", "milk_test", "2026-10-20", scc_k=400, dim=19),
        ]))
        self.assertEqual(signal(result, "expected_calving")["state"], "insufficient_data")
        self.assertFalse(signal(result, "high_scc")["details"]["persistent_pattern_confirmed"])

    def test_separate_ultrasound_uses_latest_result_and_evidence(self):
        result = evaluate_snapshot(snapshot([
            event("i1", "insemination", "2026-01-25"),
            event("u1", "pregnancy_check", "2026-03-01", result="pregnant"),
        ]))
        expected = signal(result, "expected_calving")
        self.assertEqual(expected["state"], "attention")
        self.assertIn("u1", expected["evidence_ids"])
        self.assertEqual(signal(result, "pregnancy_check")["state"], "no_signal")

    def test_negative_and_future_ultrasound_not_positive(self):
        for check_day in ("2026-10-20", "2026-11-01"):
            result = evaluate_snapshot(snapshot([
                event("i1", "insemination", "2026-09-01"),
                event("u1", "pregnancy_check", check_day, result="open"),
            ]))
            self.assertEqual(signal(result, "expected_calving")["state"], "no_signal")
            self.assertEqual(signal(result, "pregnancy_check")["state"], "attention" if check_day > "2026-10-31" else "no_signal")

    def test_duplicate_checks_or_orphan_check_require_review(self):
        for rows in ([event("u1", "pregnancy_check", "2026-10-01", result="open")], [
            event("i1", "insemination", "2026-08-01"),
            event("u1", "pregnancy_check", "2026-10-01", result="open"),
            event("u2", "pregnancy_check", "2026-10-01", result="pregnant"),
        ]):
            self.assertEqual(signal(evaluate_snapshot(snapshot(rows)), "pregnancy_check")["state"], "review_required")

    def test_invalid_payload_is_review_instead_of_zero(self):
        for value in (True, -2, "not a number", []):
            result = evaluate_snapshot(snapshot([event("m1", "milk_test", "2026-10-20", scc_k=value)]))
            self.assertEqual(signal(result, "high_scc")["state"], "review_required")
            self.assertEqual(result["input_review"][0]["record_id"], "m1")

    def test_invalid_check_result_is_not_coerced_to_missing(self):
        for value in (False, 0, [], "unknown"):
            result = evaluate_snapshot(snapshot([
                event("i1", "insemination", "2026-09-01", check_date="2026-10-01", check_result=value),
            ]))
            self.assertEqual(signal(result, "pregnancy_check")["state"], "review_required")

    def test_known_check_is_not_hidden_by_cached_future_result(self):
        result = evaluate_snapshot(snapshot([
            event("i1", "insemination", "2026-09-01", check_date="2026-11-01", check_result="pregnant"),
            event("u1", "pregnancy_check", "2026-10-20", result="open"),
        ]))
        self.assertEqual(signal(result, "pregnancy_check")["state"], "no_signal")
        self.assertEqual(signal(result, "expected_calving")["state"], "no_signal")

    def test_open_issues_and_inferred_links_block_regular_proposals(self):
        request = snapshot([event("i1", "insemination", "2026-09-01")])
        request["animals"][0]["review_ids"] = ["issue1"]
        result = evaluate_snapshot(request)
        self.assertTrue(all(s["state"] == "review_required" for s in result["signals"]))
        self.assertEqual([t["kind"] for t in result["task_proposals"]], ["data_review"])
        request["animals"][0]["review_ids"] = []
        request["events"][0]["review_required"] = True
        self.assertEqual(signal(evaluate_snapshot(request), "pregnancy_check")["state"], "review_required")

    def test_rejects_duplicate_ids_cross_animal_unknown_version_and_dates(self):
        initial = snapshot([event("m1", "milk_test", "2026-10-01")])
        for field, value in (("contract_version", True), ("contract_version", 2), ("as_of", "2026-02-30")):
            request = deepcopy(initial)
            request[field] = value
            with self.assertRaises(ValueError):
                evaluate_snapshot(request)
        for mutate in (
            lambda r: r["events"].append(r["events"][0]),
            lambda r: r["animals"].append({"id": "a1"}),
            lambda r: r["events"][0].update(animal_id="other"),
        ):
            request = deepcopy(initial)
            mutate(request)
            with self.assertRaises(ValueError):
                evaluate_snapshot(request)


class ServiceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = make_server("127.0.0.1", 0, TOKEN)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base = "http://127.0.0.1:" + str(cls.server.server_port)

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=5)

    def post(self, raw, token=TOKEN, headers=None):
        req = urllib.request.Request(self.base + "/v1/evaluate", data=raw,
            headers={"Authorization": "Bearer " + token, "Content-Type": "application/json", **(headers or {})})
        try:
            return urllib.request.urlopen(req, timeout=5)
        except urllib.error.HTTPError as error:
            return error

    def test_health_and_authenticated_calculation(self):
        with urllib.request.urlopen(self.base + "/health", timeout=5) as response:
            self.assertTrue(json.load(response)["ok"])
        with self.post(json.dumps(snapshot()).encode()) as response:
            self.assertEqual(response.status, 200)
            self.assertEqual(len(json.load(response)["signals"]), 4)

    def test_authentication_limits_and_content_type(self):
        for token, headers, expected in (("wrong", {}, 401), (TOKEN, {"Content-Length": str(MAX_BODY + 1)}, 413),
                (TOKEN, {"Content-Type": "text/plain"}, 415)):
            with self.post(b"{}", token=token, headers=headers) as response:
                self.assertEqual(response.status, expected)

    def test_bad_json_duplicate_keys_and_nan_do_not_crash_service(self):
        for raw in (b"{", b'{"contract_version":1,"contract_version":2}', b'{"a":NaN}', b'\xff', b"[]"):
            with self.post(raw) as response:
                self.assertEqual(response.status, 422)

    def test_service_requires_nontrivial_token(self):
        with self.assertRaises(ValueError):
            make_server("127.0.0.1", 0, "short")


if __name__ == "__main__":
    unittest.main()
