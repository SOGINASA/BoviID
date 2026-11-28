"""Synthetic data only. Test event/label accounting and saved-model compatibility."""

from copy import deepcopy
from datetime import date, timedelta
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from boviid_ml.features.build import CATEGORICAL_FEATURES, FEATURES, NUMERIC_FEATURES
from boviid_ml.features.dataset import build_conception_dataset
from boviid_ml.models.conception import libraries, load_candidate, predict_candidate, train


def record(rid, day, result=None, checked=None, method="normalized"):
    return {"record_id": rid, "status": "ready", "source": {"sheet": "test", "row": 1},
            "match": {"registry_record_id": "a1", "method": method},
            "data": {"event_date": day, "check_result": result, "check_date": checked, "bull_raw": "bull"}}


class TrainingDatasetTests(unittest.TestCase):
    def dataset(self, rows):
        registry = [{"record_id": "a1", "status": "ready", "data": {"sex": "female", "birth_date": "2020-01-01"}}]
        tables = {"registry": registry, "inseminations": rows, "calvings": [], "milk_tests": [], "treatments": []}
        with patch("boviid_ml.features.dataset.verify_package", return_value={"batch_id": "test", "source": {"sha256": "0" * 64}}), \
                patch("boviid_ml.features.dataset.read_rows", side_effect=lambda _, name: tables[name]):
            return build_conception_dataset(Path("not-read"), date(2026, 10, 31))

    def test_negative_label_is_taken_from_its_row_not_inferred_from_a_repeat(self):
        rows = [record("i1", "2026-01-01", "open", "2026-02-05"), record("i2", "2026-01-22")]
        result, report, _ = self.dataset(rows)
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["target"], 0)
        self.assertEqual(report["quality_flags"]["negative_check_recorded_after_repeat_service"], 1)
        rows[0]["data"]["check_result"] = None
        result, report, _ = self.dataset(rows)
        self.assertEqual(result, [])
        self.assertEqual(report["excluded"]["missing_confirmed_label"], 2)

    def test_multiple_services_before_positive_check_are_not_assigned_a_success(self):
        rows = [record("i1", "2026-01-01", "pregnant", "2026-02-05"), record("i2", "2026-01-22")]
        result, report, _ = self.dataset(rows)
        self.assertEqual(result, [])
        self.assertEqual(report["excluded"]["positive_check_has_multiple_possible_services"], 1)

    def test_same_day_services_and_inferred_link_are_excluded(self):
        rows = [record("i1", "2026-01-01", "open", "2026-02-05"),
                record("i2", "2026-01-01", "open", "2026-02-05"),
                record("i3", "2026-03-01", "open", "2026-04-05", method="inferred")]
        result, report, dropped = self.dataset(rows)
        self.assertEqual(result, [])
        self.assertEqual(report["source_services"], sum(report["excluded"].values()))
        self.assertEqual(len(dropped), 3)

    def test_future_label_is_not_available_and_current_target_is_not_a_feature(self):
        rows = [record("i1", "2026-10-01", "pregnant", "2026-11-05"),
                record("i2", "2026-05-01", "open", "2026-06-05")]
        result, report, _ = self.dataset(rows)
        self.assertEqual(report["excluded"]["label_not_yet_available"], 1)
        self.assertEqual(set(result[0]["features"]), set(FEATURES))
        self.assertNotIn("i2", {r["id"] for r in result[0]["feature_evidence"]})


class SavedModelTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            cls.lib = libraries()
        except RuntimeError:
            raise unittest.SkipTest("Install .[training] for model fit tests")
        cls.directory = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.directory.cleanup)
        cls.rows = []
        for year in (2024, 2025, 2026):
            for i in range(120):
                day = date(year, 1, 1) + timedelta(days=i)
                features = {field: float(i % 11) for field in NUMERIC_FEATURES}
                features.update({field: "test-category" for field in CATEGORICAL_FEATURES})
                features["age_days"] = float(700 + (i % 2) * 800)
                cls.rows.append({"record_id": f"{year}-{i}", "animal_id": f"cow-{i % 60}",
                    "event_date": day.isoformat(), "label_available_on": (day + timedelta(days=35)).isoformat(),
                    "target": i % 2, "features": features, "feature_evidence": []})
        data_report = {"source_sha256": "1" * 64, "examples": len(cls.rows)}
        cls.output = Path(cls.directory.name) / "candidate"
        with patch("boviid_ml.models.conception.build_conception_dataset", return_value=(cls.rows, data_report, [])):
            cls.report = train(Path(cls.directory.name) / "source", cls.output, date(2026, 10, 31))
        cls.bundle = load_candidate(cls.output)

    def test_saved_artifact_keeps_holdout_separate_and_does_not_enable_live_model(self):
        self.assertFalse(self.report["ready_for_live_predictions"])
        self.assertLess(self.report["split"]["final_fit"]["latest_label"], "2026-01-01")
        self.assertEqual(self.report["split"]["test"]["n"], 120)
        self.assertEqual(len(self.report["validation_candidates"]), 4)
        self.assertEqual(len(self.report["test"]["calibration_bins"]), 10)
        self.assertIn("scikit-learn", self.report["versions"])

    def test_inference_handles_unseen_category_and_returns_real_probability_contrasts(self):
        features = {**self.rows[-1]["features"], "bull": "not-seen-in-training"}
        original = deepcopy(features)
        result = predict_candidate(self.bundle, features, "2026-10-31")
        self.assertGreaterEqual(result["score"], 0)
        self.assertLessEqual(result["score"], 1)
        self.assertEqual(len(result["factors"]), 3)
        self.assertFalse(result["ready_for_live_predictions"])
        self.assertNotIn("herd_avg", result)
        self.assertEqual(features, original)
        self.assertIn("not_SHAP", result["explanation_method"])

    def test_retrospective_inference_and_bad_features_are_rejected(self):
        features = self.rows[-1]["features"]
        with self.assertRaises(ValueError):
            predict_candidate(self.bundle, features, "2025-12-31")
        with self.assertRaises(ValueError):
            predict_candidate(self.bundle, {**features, "age_days": float("inf")}, "2026-10-31")
        with self.assertRaises(ValueError):
            predict_candidate(self.bundle, {}, "2026-10-31")

    def test_corrupted_model_is_rejected_before_deserialization(self):
        directory = Path(self.directory.name) / "corrupt"
        directory.mkdir()
        (directory / "report.json").write_text(json.dumps(self.report), encoding="utf-8")
        (directory / "model.joblib").write_bytes(b"not a model")
        with self.assertRaises(ValueError):
            load_candidate(directory)

    def test_existing_output_is_never_overwritten(self):
        with self.assertRaises(ValueError):
            train(Path(self.directory.name) / "source", self.output, date(2026, 10, 31))


if __name__ == "__main__":
    unittest.main()
