"""cull_risk_90d: features see only the past; sales are not culls (synthetic data)."""

from datetime import date
import unittest

from boviid_ml.features import cull_risk as F
from boviid_ml.models import cull_risk as model
from boviid_ml import serving

ANIMAL = {"birth_date": "2020-01-01"}


def ev(i, typ, day, **payload):
    return {"id": i, "type": typ, "event_date": day, "payload": payload}


HISTORY = [
    ev("c1", "calving", "2025-01-10", lactation_no=2),
    ev("i1", "insemination", "2025-03-01", check_date="2025-04-01", check_result="open"),
    ev("i2", "insemination", "2025-04-20", check_date="2025-05-25", check_result="open"),
    ev("m1", "milk_test", "2025-05-01", milk_kg=30.0, scc_k=150.0),
    ev("m2", "milk_test", "2025-06-01", milk_kg=26.0, scc_k=450.0),
    ev("t1", "treatment", "2025-05-10", category="other", diagnosis="мастит кл."),
    ev("g1", "movement", "2025-05-10", to_group="Госпиталь"),
    ev("g2", "movement", "2025-05-20", to_group="Дойное 2"),
]


class FeatureTests(unittest.TestCase):
    def test_values_from_past_events(self):
        v = F.build_features(ANIMAL, HISTORY, date(2025, 6, 15))
        self.assertEqual(v["lactation_no"], 2)
        self.assertEqual(v["dim"], 156)
        self.assertEqual(v["failed_services_cycle"], 2)
        self.assertEqual(v["pregnant"], 0)
        self.assertEqual(v["milk_trend_3"], -4.0)
        self.assertEqual(v["mastitis_12m"], 1)  # «мастит кл.» in the «other» category still counts
        self.assertEqual(v["hospital_days_12m"], 10)
        self.assertEqual(v["group_kind"], "lactating")

    def test_future_events_and_disposals_do_not_change_features(self):
        t = date(2025, 6, 15)
        future = HISTORY + [ev("x1", "treatment", "2025-07-01", category="hoof"), ev("d1", "disposal", "2025-06-20", kind="cull_sale"),
                            ev("i3", "insemination", "2025-06-01", check_date="2025-07-05", check_result="pregnant")]
        before = F.build_features(ANIMAL, HISTORY, t)
        after = F.build_features(ANIMAL, future, t)
        self.assertEqual({k: v for k, v in after.items() if k != "services_cycle"}, {k: v for k, v in before.items() if k != "services_cycle"})
        self.assertEqual(after["pregnant"], 0)  # the УЗИ is dated after t

    def test_texts(self):
        v = F.build_features(ANIMAL, HISTORY, date(2025, 6, 15))
        self.assertEqual(F.factor_text("failed_services_cycle", v), "2 неудачных осеменения подряд")
        self.assertEqual(F.factor_text("days_not_pregnant", v), "156 дней без стельности")
        self.assertEqual(F.factor_text("mastitis_12m", v), "1 мастит за 12 месяцев")


class DatasetTests(unittest.TestCase):
    def test_label_window_and_sale_censoring(self):
        def animal(i):
            return {"id": i, "sex": "female", "birth_date": "2020-01-01", "status": "in_herd"}
        events = lambda i: [{"id": f"c-{i}", "animal_id": i, "date": "2022-06-01", "lactation_no": 1, "match": "exact"}]
        db = {"animals": [animal("a"), animal("b"), animal("c")],
              "events": {"calving": events("a") + events("b") + events("c"),
                         "disposal": [{"id": "d1", "animal_id": "a", "date": "2022-11-15", "kind": "forced_cull"},
                                      {"id": "d2", "animal_id": "b", "date": "2022-11-15", "kind": "sale"}]}}
        rows, report = model.build_dataset(db, date(2023, 3, 1))
        a = {r["t"]: r["target"] for r in rows if r["animal_id"] == "a"}
        self.assertEqual(a, {"2022-09-01": 1, "2022-10-01": 1, "2022-11-01": 1})  # no rows after disposal
        self.assertNotIn("b", {r["animal_id"] for r in rows if r["t"] <= "2022-11-01"})
        self.assertEqual(report["censored_by_sale"], 3)
        self.assertTrue(all(r["target"] == 0 for r in rows if r["animal_id"] == "c"))


class BatchTests(unittest.TestCase):
    def test_batch_without_models_returns_empty_results(self):
        import os, tempfile
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as root, patch.dict(os.environ, {"ML_ARTIFACTS_DIR": root, "CONCEPTION_MODEL_DIR": "", "CULL_MODEL_DIR": ""}):
            res = serving.predict_batch({"contract_version": 1, "as_of": "2026-10-31",
                                         "animals": [{"id": "a", "birth_date": "2020-01-01", "conception": True, "cull_risk": True}],
                                         "events": [{**e, "animal_id": "a"} for e in HISTORY]})
        self.assertEqual(res["results"], {"a": {"conception": None, "cull_risk_90d": None}})
        self.assertIsNone(res["cull_threshold"])
        with self.assertRaises(ValueError):
            serving.predict_batch({"contract_version": 1, "as_of": "2026-10-31", "animals": [{}] * 501, "events": []})


if __name__ == "__main__":
    unittest.main()
