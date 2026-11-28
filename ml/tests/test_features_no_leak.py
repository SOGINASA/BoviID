"""Counterfactual future mutations must not change features available at prediction time."""

from copy import deepcopy
from datetime import date
import unittest

from boviid_ml.features.build import FEATURES, HistoryEvent, build_conception_features
from boviid_ml.models.conception import partition


DAY = "2026-06-01"
ANIMAL = {"birth_date": "2022-01-01", "breed": "breed", "arrival_date": None}
PLAN = {"animal_id": "a1", "event_date": DAY, "bull_raw": "bull", "sexed": False,
        "technician": "staff", "heat_detection_raw": "observation"}


def history(rid, kind, day, **data):
    return HistoryEvent(rid, "a1", kind, date.fromisoformat(day), data)


class FeatureLeakageTests(unittest.TestCase):
    def test_future_and_same_day_events_do_not_change_features(self):
        earlier = [history("c1", "calving", "2026-01-01", lactation_no=2),
                   history("m1", "milk_test", "2026-05-01", milk_kg=20, scc_k=200)]
        expected, _ = build_conception_features(ANIMAL, PLAN, earlier)
        for day in (DAY, "2026-06-02", "2027-01-01"):
            additions = [history("future-c", "calving", day, lactation_no=99),
                         history("future-i", "insemination", day, check_date=day, check_result="open"),
                         history("future-m", "milk_test", day, milk_kg=99, scc_k=99999),
                         history("future-t", "treatment", day)]
            actual, evidence = build_conception_features(ANIMAL, PLAN, earlier + additions)
            self.assertEqual(expected, actual)
            self.assertTrue(all(row["available_on"] < DAY for row in evidence))

    def test_current_outcome_and_current_registry_state_are_not_predictors(self):
        baseline, _ = build_conception_features(ANIMAL, PLAN, [])
        changed_plan = {**PLAN, "check_result": "pregnant", "check_date": "2026-07-01", "target": 1}
        changed_animal = {**ANIMAL, "group": "future hospital", "status": "culled", "inventory": "12345", "note": "future diagnosis"}
        actual, _ = build_conception_features(changed_animal, changed_plan, [])
        self.assertEqual(actual, baseline)
        self.assertEqual(set(actual), set(FEATURES))

    def test_previous_ultrasound_is_only_known_strictly_before_service(self):
        for checked, count in (("2026-05-31", 1), (DAY, 0), ("2026-06-02", 0)):
            rows = [history("i1", "insemination", "2026-04-01", check_date=checked, check_result="open")]
            values, evidence = build_conception_features(ANIMAL, PLAN, rows)
            self.assertEqual(values["known_open_cycle"], count)
            self.assertTrue(all(row["available_on"] < DAY for row in evidence))

    def test_new_cycle_excludes_old_milk_and_attempt_counts(self):
        rows = [history("m1", "milk_test", "2026-01-01", milk_kg=50, scc_k=300),
                history("i1", "insemination", "2026-01-02", check_result="open", check_date="2026-02-10"),
                history("c1", "calving", "2026-05-01", lactation_no=3)]
        values, _ = build_conception_features(ANIMAL, PLAN, rows)
        self.assertEqual(values["previous_attempts_cycle"], 0)
        self.assertEqual(values["known_open_cycle"], 0)
        self.assertIsNone(values["milk_kg"])
        self.assertEqual(values["days_since_calving"], 31)

    def test_missing_latest_or_duplicate_milk_is_not_filled_from_an_older_test(self):
        old = history("m1", "milk_test", "2026-04-01", scc_k=100, milk_kg=20)
        for latest in ([history("m2", "milk_test", "2026-05-01", suspect=True, scc_k=999)],
                       [history("m2", "milk_test", "2026-05-01")],
                       [history("m2", "milk_test", "2026-05-01", scc_k=100), history("m3", "milk_test", "2026-05-01", scc_k=200)]):
            values, _ = build_conception_features(ANIMAL, PLAN, [old, *latest])
            self.assertIsNone(values["scc_log1p"])

    def test_history_order_is_irrelevant_and_input_is_not_mutated(self):
        rows = [history("m1", "milk_test", "2026-04-01", milk_kg=20), history("c1", "calving", "2026-01-01", lactation_no=1)]
        original = deepcopy(rows)
        expected = build_conception_features(ANIMAL, PLAN, rows)
        self.assertEqual(expected, build_conception_features(ANIMAL, PLAN, list(reversed(rows))))
        self.assertEqual(original, rows)

    def test_other_animal_or_impossible_service_is_rejected(self):
        with self.assertRaises(ValueError):
            build_conception_features(ANIMAL, PLAN, [HistoryEvent("x", "other", "milk_test", date(2025, 1, 1), {})])
        with self.assertRaises(ValueError):
            build_conception_features({**ANIMAL, "birth_date": "2027-01-01"}, PLAN, [])

    def test_labels_unavailable_at_split_boundary_are_purged(self):
        def row(rid, day, label):
            return {"record_id": rid, "event_date": day, "label_available_on": label}
        rows = [row("train", "2024-01-01", "2024-02-01"), row("purged1", "2024-12-15", "2025-01-20"),
                row("validation", "2025-01-01", "2025-02-10"), row("purged2", "2025-12-15", "2026-01-20"),
                row("test", "2026-01-01", "2026-02-10")]
        train, validation, test, purged = partition(rows, date(2025, 1, 1), date(2026, 1, 1))
        self.assertEqual([r["record_id"] for r in train], ["train"])
        self.assertEqual([r["record_id"] for r in validation], ["validation"])
        self.assertEqual([r["record_id"] for r in test], ["test"])
        self.assertEqual(len(purged), 2)


if __name__ == "__main__":
    unittest.main()
