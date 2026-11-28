"""Synthetic tests for deterministic aliases, past-only trends and temporal selection."""

from copy import deepcopy
from datetime import date, timedelta
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from boviid_ml.features import build as v1
from boviid_ml.features import conception_v2 as v2
from boviid_ml.models import conception_v2 as model
from boviid_ml.models.conception import libraries


ANIMAL = {"birth_date": "2021-01-01", "breed": "test"}
PLAN = {"animal_id": "a1", "event_date": "2026-06-01", "bull_raw": "bull", "sexed": False}


def event(rid, kind, day, **data):
    return v1.HistoryEvent(rid, "a1", kind, date.fromisoformat(day), data)


class FeatureV2Tests(unittest.TestCase):
    def test_catalogue_aliases_merge_punctuation_and_name_code_combinations(self):
        aliases = v2.bull_aliases([{"status": "ready", "data": {"code": "TEST-123", "name": "Тестовый бык"}}])
        for raw in ("test-123", "TEST 123", "Тестовый бык", "Тестовый бык (TEST-123)", "ＴＥＳＴ１２３"):
            values, _ = v2.build_features(ANIMAL, {**PLAN, "bull_raw": raw}, [], aliases)
            self.assertEqual(values["bull"], "TEST-123")
        values, _ = v2.build_features(ANIMAL, {**PLAN, "bull_raw": "Тестовый бычок"}, [], aliases)
        self.assertTrue(values["bull"].startswith("unresolved:"))

    def test_ambiguous_names_and_colliding_normalized_codes_are_not_guessed(self):
        rows = [{"status": "ready", "data": {"code": "AB-12", "name": "Same"}},
                {"status": "ready", "data": {"code": "A-B12", "name": "Same"}},
                {"status": "review", "data": {"code": "OTHER", "name": "Ignored"}}]
        aliases = v2.bull_aliases(rows)
        self.assertNotIn(v2.reference_key("Same"), aliases)
        self.assertNotIn(v2.reference_key("AB12"), aliases)
        self.assertNotIn(v2.reference_key("Ignored"), aliases)

    def test_dim_from_previous_test_is_available_without_a_recorded_calving(self):
        rows = [event("m1", "milk_test", "2026-05-20", days_in_milk=40, milk_kg=20)]
        values, evidence = v2.build_features(ANIMAL, PLAN, rows)
        self.assertEqual(values["last_recorded_dim"], 40)
        self.assertEqual(values["estimated_dim"], 52)
        self.assertEqual(values["lactation_history"], "milk_only")
        self.assertIsNone(values["days_since_calving"])
        self.assertTrue(all(r["available_on"] < PLAN["event_date"] for r in evidence))

    def test_new_calving_and_counter_reset_do_not_create_cross_cycle_trends(self):
        old = event("m1", "milk_test", "2026-04-01", days_in_milk=200, milk_kg=30, scc_k=200)
        latest = event("m2", "milk_test", "2026-05-01", days_in_milk=5, milk_kg=20, scc_k=300)
        values, _ = v2.build_features(ANIMAL, PLAN, [old, latest])
        self.assertIsNone(values["milk_delta_60d"])
        self.assertIsNone(values["scc_log_delta_60d"])
        values, _ = v2.build_features(ANIMAL, PLAN, [old, event("c1", "calving", "2026-04-30", lactation_no=2), latest])
        self.assertIsNone(values["milk_delta_60d"])

    def test_missing_latest_and_duplicate_tests_are_not_bridged(self):
        old = event("m1", "milk_test", "2026-04-01", milk_kg=30, scc_k=200)
        for recent in ([event("m2", "milk_test", "2026-05-01")],
                       [event("m2", "milk_test", "2026-05-01", days_in_milk=1), event("m3", "milk_test", "2026-05-01", days_in_milk=2)]):
            values, _ = v2.build_features(ANIMAL, PLAN, [old, *recent])
            self.assertIsNone(values["milk_delta_60d"])
            self.assertIsNone(values["last_recorded_dim"])

    def test_negative_trends_are_valid_and_future_mutations_do_not_change_features(self):
        rows = [event("m1", "milk_test", "2026-04-01", days_in_milk=20, milk_kg=30, scc_k=200),
                event("m2", "milk_test", "2026-05-01", days_in_milk=50, milk_kg=20, scc_k=100)]
        expected, _ = v2.build_features(ANIMAL, PLAN, rows)
        self.assertEqual(expected["milk_delta_60d"], -10)
        self.assertLess(expected["scc_log_delta_60d"], 0)
        for day in (PLAN["event_date"], "2026-08-01"):
            future = [event("x", "milk_test", day, days_in_milk=999, milk_kg=999), event("y", "treatment", day)]
            actual, _ = v2.build_features(ANIMAL, {**PLAN, "check_result": "pregnant"}, rows + future)
            self.assertEqual(expected, actual)


class SelectionTests(unittest.TestCase):
    def test_future_fold_and_labels_crossing_boundary_are_blocked(self):
        rows = [{"event_date": "2023-12-01", "label_available_on": "2024-01-05"},
                {"event_date": "2023-11-01", "label_available_on": "2023-12-05"},
                {"event_date": "2024-02-01", "label_available_on": "2024-03-05"},
                {"event_date": "2024-06-20", "label_available_on": "2024-07-25"},
                {"event_date": "2026-01-01", "label_available_on": "2026-02-05"}]
        fit, valid = model.rolling_split(rows, "2024-01-01", "2024-07-01")
        self.assertEqual(len(fit), 1)
        self.assertEqual(len(valid), 1)
        with self.assertRaises(ValueError):
            model.rolling_split(rows, "2025-07-01", "2026-07-01")

    def result(self, name, losses, pooled, unseen=0.7):
        return {"candidate": {"id": name}, "folds": [{"metrics": {"log_loss": value}} for value in losses],
                "pooled": {"log_loss": pooled}, "unseen_animals": {"log_loss": unseen}}

    def test_selection_requires_stability_and_does_not_use_historical_diagnostic(self):
        baseline = self.result("v1_reference", [0.7] * 4, 0.7)
        overfit = self.result("overfit", [0.8, 0.8, 0.5, 0.5], 0.65)
        stable = self.result("stable", [0.69, 0.69, 0.69, 0.71], 0.695)
        values = [baseline, overfit, stable]
        self.assertEqual(model.choose_candidate(values)["candidate"]["id"], "stable")
        changed = deepcopy(values)
        changed[0]["historical_2026_diagnostic"] = {"auc": 1.0}
        changed[2]["historical_2026_diagnostic"] = {"auc": 0.0}
        self.assertEqual(model.choose_candidate(changed)["candidate"]["id"], "stable")

    def test_unseen_regression_or_tiny_gain_keeps_the_reference(self):
        for contender in (self.result("bad_unseen", [0.6] * 4, 0.6, unseen=0.72),
                          self.result("tiny", [0.699] * 4, 0.699)):
            values = [self.result("v1_reference", [0.7] * 4, 0.7), contender]
            self.assertEqual(model.choose_candidate(values)["candidate"]["id"], "v1_reference")


class ArtifactV2Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            libraries()
        except RuntimeError:
            raise unittest.SkipTest("Install .[training]")
        cls.directory = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.directory.cleanup)
        rows = []
        for year in (2022, 2023, 2024, 2025):
            for index in range(300):
                day = date(year, 1, 1) + timedelta(days=index)
                features = {field: 1.0 for field in v2.NUMERIC_FEATURES}
                features.update({field: "test" for field in v2.CATEGORICAL_FEATURES})
                features["estimated_dim"] = 100.0 if index % 2 else 300.0
                rows.append({"record_id": f"{year}-{index}", "animal_id": f"a{index % 60}", "target": index % 2,
                             "event_date": day.isoformat(), "label_available_on": (day + timedelta(days=35)).isoformat(), "features": features})

        def dataset(_, as_of, **kwargs):
            if as_of != date(2025, 12, 31):
                raise AssertionError("2026 was read during selection")
            result = deepcopy(rows)
            if "feature_builder" not in kwargs:
                for row in result:
                    row["features"] = {field: row["features"][field] for field in v1.FEATURES}
            return result, {"source_sha256": "0" * 64}, []

        cls.output = Path(cls.directory.name) / "model"
        with patch.object(model, "CANDIDATES", [model.CANDIDATES[0], model.CANDIDATES[1]]), \
             patch.object(model, "build_conception_dataset", side_effect=dataset), patch.object(model, "read_rows", return_value=[]):
            cls.report = model.train(Path(cls.directory.name) / "source", cls.output, date(2026, 10, 31))
        cls.bundle = model.load_candidate(cls.output)

    def test_artifact_stays_experimental_and_selection_is_auditable(self):
        self.assertEqual(self.report["selected"]["profile"], "v2")
        self.assertEqual(self.report["ready_for_live_predictions"], all(self.report["serving_gate"].values()))
        self.assertFalse(self.report["independent_validation_available"])
        self.assertEqual(self.report["explanation_method"], "linear_shap")
        metrics = json.loads((self.output / "metrics.json").read_text(encoding="utf-8"))
        self.assertEqual(metrics["model_version"], self.report["model_version"])
        self.assertIn("herd_rate", metrics["development"])
        self.assertIsNone(self.report["historical_2026_diagnostic"])
        self.assertTrue((self.output / "locked_selection.json").exists())
        self.assertTrue((self.output / "selection_plan.json").exists())

    def test_prediction_has_herd_rate_and_additive_shap_factors(self):
        from boviid_ml import explain
        result, evidence = model.predict_history(self.bundle, ANIMAL, PLAN, [event("m1", "milk_test", "2026-05-01", days_in_milk=100)])
        self.assertTrue(0 <= result["score"] <= 1)
        self.assertLessEqual(len(result["factors"]), 3)
        self.assertEqual(result["herd_avg"], self.bundle["metadata"]["herd_rate"]["value"])
        self.assertTrue(all(f["text"] and abs(f["delta_pp"]) > 0 for f in result["factors"]))
        self.assertTrue(all(r["available_on"] < PLAN["event_date"] for r in evidence))
        features, _ = v2.build_features(ANIMAL, PLAN, [event("m1", "milk_test", "2026-05-01", days_in_milk=100)], self.bundle["bull_aliases"])
        frame = model.make_frame([{"features": features}], "v2", libraries())
        base, phis = explain.contributions(self.bundle["pipeline"], frame, self.bundle["explain"])[0]
        score, p0, pp = explain.to_pp(base, phis)
        self.assertAlmostEqual(score, self.bundle["pipeline"].predict_proba(frame)[0, 1], places=9)
        self.assertAlmostEqual(sum(pp.values()), (score - p0) * 100, places=9)
        with self.assertRaises(ValueError):
            model.predict_history(self.bundle, ANIMAL, {**PLAN, "event_date": "2025-01-01"}, [])

    def test_unknown_plan_inputs_are_marginalised_not_explained(self):
        result, _ = model.predict_history(self.bundle, ANIMAL, {**PLAN, "bull_raw": None, "sexed": None},
                                          [], unknown=("bull", "sexed", "heat_detection", "technician"))
        self.assertFalse({"bull", "sexed", "heat_detection", "technician"} & {f["feature"] for f in result["factors"]})
        with self.assertRaises(ValueError):
            model.predict_history(self.bundle, ANIMAL, PLAN, [], unknown=("age_days",))

    def test_corrupt_file_is_rejected_before_loading(self):
        output = Path(self.directory.name) / "corrupt"
        output.mkdir()
        (output / "report.json").write_text(json.dumps(self.report), encoding="utf-8")
        (output / "model.joblib").write_bytes(b"corrupt")
        with self.assertRaises(ValueError):
            model.load_candidate(output)


if __name__ == "__main__":
    unittest.main()
