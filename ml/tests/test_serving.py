"""DB-format adapter, factor texts and the internal prediction routes (no customer data)."""

from datetime import date
import json
import os
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch
import urllib.error
import urllib.request

from boviid_ml import explain, serving
from boviid_ml.service import make_server

TOKEN = "t" * 40


def request(**overrides):
    body = {"contract_version": 1, "as_of": "2026-10-31",
            "animal": {"id": "a1", "birth_date": "2021-01-01", "breed": "голштинская"},
            "plan": {"date": "2026-10-31"},
            "events": [
                {"id": "c1", "animal_id": "a1", "type": "calving", "event_date": "2026-07-01", "payload": {"lactation_no": 3}},
                {"id": "i1", "animal_id": "a1", "type": "insemination", "event_date": "2026-09-01",
                 "payload": {"bull_id": "x", "heat_detection": "observation", "check_date": "2026-10-05", "check_result": "open"}},
                {"id": "m1", "animal_id": "a1", "type": "milk_test", "event_date": "2026-10-10",
                 "payload": {"milk_kg": 31.5, "scc_k": 120, "dim": 101, "suspect": False}},
                {"id": "m2", "animal_id": "a1", "type": "milk_test", "event_date": "2026-10-20",
                 "payload": {"milk_kg": 30.0, "scc_k": 140, "dim": 111}, "review_required": True},
                {"id": "v1", "animal_id": "a1", "type": "vet_procedure", "event_date": "2026-10-01", "payload": {}},
            ]}
    body.update(overrides)
    return body


class AdapterTests(unittest.TestCase):
    def test_db_payloads_map_to_training_field_names(self):
        rows = serving.history_from_events("a1", request()["events"])
        by_id = {r.id: r for r in rows}
        self.assertEqual(set(by_id), {"c1", "i1", "m1"})  # inferred link and other types excluded
        self.assertEqual(by_id["m1"].data["days_in_milk"], 101)
        self.assertEqual(by_id["i1"].data["check_result"], "open")
        self.assertEqual(by_id["c1"].data["lactation_no"], 3)
        self.assertEqual(by_id["m1"].day, date(2026, 10, 10))

    def test_other_animal_history_is_rejected(self):
        events = request()["events"]
        events[0]["animal_id"] = "a2"
        with self.assertRaises(ValueError):
            serving.history_from_events("a1", events)

    def test_plan_uses_workbook_wording_and_lists_missing_inputs(self):
        plan, unknown, display = serving.plan_from_request("a1", {"date": "2026-10-31", "bull_code": "011HO14592",
                                                                  "bull_name": "Rinaldo", "sexed": False,
                                                                  "heat_detection": "synchronization"})
        self.assertEqual(plan["heat_detection_raw"], "синхронизация")
        self.assertIsNone(plan["sexed"])  # conventional semen was an empty cell in the workbook
        self.assertEqual(plan["bull_raw"], "011HO14592")
        self.assertEqual(unknown, ["technician"])
        self.assertEqual(display["bull"], "Rinaldo (011HO14592)")
        with self.assertRaises(ValueError):
            serving.plan_from_request("a1", {"date": "2026-10-31", "heat_detection": "guess"})

    def test_missing_model_is_reported_not_invented(self):
        with tempfile.TemporaryDirectory() as root, patch.dict(os.environ, {"ML_ARTIFACTS_DIR": root, "CONCEPTION_MODEL_DIR": ""}):
            with self.assertRaises(serving.ModelNotReady):
                serving.predict_conception(request())
            self.assertEqual(serving.models(), {"models": []})

    def test_date_after_as_of_is_rejected(self):
        with self.assertRaises(ValueError):
            serving.predict_conception(request(plan={"date": "2026-11-05"}))


class TextTests(unittest.TestCase):
    def test_russian_plural_and_units(self):
        values = {"previous_attempts_cycle": 3.0, "known_open_cycle": 1.0, "milk_tests_90d": 5.0,
                  "scc_log1p": 5.198497031265826, "days_since_calving": 21.0, "age_days": 1000.0, "sexed": "unknown",
                  "bull": "unresolved:x", "treatments_90d": 0.0}
        text = lambda f: explain.factor_text(f, values, "2026-10-31")
        self.assertEqual(text("previous_attempts_cycle"), "3 предыдущих осеменения в цикле")
        self.assertEqual(text("known_open_cycle"), "1 отрицательное УЗИ в цикле")
        self.assertEqual(text("milk_tests_90d"), "5 контрольных доек в лактации за 90 дней")
        self.assertEqual(explain.factor_text("milk_tests_90d", {"milk_tests_90d": 0.0}, "2026-10-31"),
                         "Нет контрольных доек в лактации за 90 дней")
        self.assertEqual(text("scc_log1p"), "Сом. клетки 180 тыс./мл")
        self.assertEqual(text("days_since_calving"), "21 день после отёла")
        self.assertEqual(text("age_days"), "Возраст 2,7 года")
        self.assertEqual(text("season"), "Осеменение в октябре")
        self.assertEqual(text("sexed"), "Обычное семя")
        self.assertEqual(text("bull"), "Бык не найден в справочнике")
        self.assertEqual(text("treatments_90d"), "Не лечилась 90 дней")

    def test_column_groups_merge_encodings(self):
        names = ["numeric__milk_kg", "numeric__missingindicator_milk_kg", "numeric__month_sin", "numeric__month_cos",
                 "categorical__lactation_history_calving_only", "categorical__lactation_no_x", "splines__age_days_sp_0"]
        self.assertEqual(explain.column_groups(names, ["milk_kg", "month_sin", "month_cos", "lactation_history", "lactation_no", "age_days"]),
                         ["milk_kg", "milk_kg", "season", "season", "lactation_history", "lactation_no", "age_days"])

    def test_pp_scaling_is_additive_and_bounded(self):
        score, p0, pp = explain.to_pp(-0.4, {"a": 0.3, "b": -0.1, "c": 0.0})
        self.assertAlmostEqual(sum(pp.values()), (score - p0) * 100)
        self.assertGreater(pp["a"], 0)
        self.assertLess(pp["b"], 0)
        _, _, flat = explain.to_pp(0.0, {"a": 1e-12})
        self.assertAlmostEqual(flat["a"], 1e-12 * 0.25 * 100)


class RouteTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = tempfile.TemporaryDirectory()
        cls.env = patch.dict(os.environ, {"ML_ARTIFACTS_DIR": cls.root.name, "CONCEPTION_MODEL_DIR": ""})
        cls.env.start()
        cls.server = make_server("127.0.0.1", 0, TOKEN)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base = f"http://127.0.0.1:{cls.server.server_address[1]}"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.env.stop()
        cls.root.cleanup()

    def call(self, path, body=None, token=TOKEN):
        data = None if body is None else json.dumps(body).encode()
        req = urllib.request.Request(self.base + path, data=data, method="GET" if body is None else "POST",
                                     headers={"Content-Type": "application/json", "Authorization": "Bearer " + token})
        try:
            with urllib.request.urlopen(req, timeout=5) as res:
                return res.status, json.loads(res.read())
        except urllib.error.HTTPError as error:
            return error.code, json.loads(error.read())

    def test_models_requires_token(self):
        self.assertEqual(self.call("/v1/models", token="wrong")[0], 401)
        self.assertEqual(self.call("/v1/models"), (200, {"models": []}))

    def test_prediction_without_artifact_is_503(self):
        status, body = self.call("/v1/predict/conception", request())
        self.assertEqual((status, body["code"]), (503, "model_not_ready"))
        self.assertEqual(self.call("/v1/predict/conception", {"contract_version": 9})[0], 422)


if __name__ == "__main__":
    unittest.main()
