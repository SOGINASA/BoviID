"""SQL loader for PostgreSQL: synthetic fixtures only."""

import unittest

from boviid_ml import dbload


def fixtures():
    animal = lambda i, inv, birth, **extra: {"id": i, "inv": inv, "inzh": extra.pop("inzh", None), "inzh_raw": None, "name": None,
                                             "sex": "female", "breed": "Голштинская", "birth_date": birth, "origin": "own",
                                             "origin_country": None, "foreign_id": None, "arrival_date": None, "dam_id": None,
                                             "sire_bull_id": "B1", "status": "in_herd", "created_from": "registry",
                                             "source": {"sheet": "Реестр", "row": 2}, "raw": {}, **extra}
    return {
        "meta": {"as_of_date": "2026-10-31", "file_name": "x.xlsx", "file_sha256": "0" * 64, "built_at": "2026-11-28T10:00:00"},
        "groups": [{"name": "Дойное 1", "kind": "lactating", "sort": 1}],
        "bulls": [{"id": "B1", "code": "B1", "name": "Bull", "breed": "Голштинская", "supplier": None, "country": None}],
        "animals": [animal("a1", 1001, "2020-01-01", status="culled", disposal_date="2023-05-01", inzh="KZT123456789"),
                    animal("a2", 1001, "2022-01-01", dam_id="a1", inzh="KZT123456789"),
                    animal("a3", 1002, "2021-01-01", inzh="KZ 12")],
        "states": {"a2": {"group": "Дойное 1", "phys": "open", "lactation_no": 2, "dim": 40, "repro": {"days": 3},
                          "last_milk": {"kg": 30.5}, "on_treatment": True}},
        "gaps": {"a2": [{"code": "no_dam", "text": "Нет матери"}]},
        "events": {
            "insemination": [{"id": "ins-1", "type": "insemination", "animal_id": "a2", "date": "2026-09-01", "bull_id": "B1",
                              "bull_raw": "Bull B1", "sexed": False, "technician": "Иванова Т.", "heat_detection": "observation",
                              "check_date": "2026-10-05", "check_result": "open", "source": {"sheet": "Осеменения", "row": 2}, "match": "exact"}],
            "treatment": [{"id": "tr-1", "type": "treatment", "animal_id": "a2", "date": "2026-10-28", "drug": "Д", "diagnosis": "Мастит",
                           "category": "udder", "course_days": 3, "milk_withdrawal_days": 4, "route": None, "dose": None, "vet": "В",
                           "source": {"sheet": "Ветжурнал", "row": 5}, "match": "inferred"}],
            "milk_test": [{"id": "m-1", "type": "milk_test", "animal_id": "ghost", "date": "2026-10-01", "source": {"sheet": "К", "row": 3}}],
        },
        "import": {"id": "imp-1", "started_at": "2026-11-28T10:00:00", "sheets": []},
        "issues": [{"id": "iss-1", "sheet": "Реестр", "row": 9, "code": "inzh_missing", "severity": "warning", "message": "m",
                    "raw": {}, "candidates": [{"animal_id": "a3"}], "animal_id": "a3", "status": "open"}],
    }


class LoaderTests(unittest.TestCase):
    def test_csv_null_and_quoting(self):
        self.assertEqual(dbload.csv_field(None), "")
        self.assertEqual(dbload.csv_field(""), '""')
        self.assertEqual(dbload.csv_field('a"b'), '"a""b"')
        self.assertEqual(dbload.csv_field(True), "true")
        self.assertEqual(dbload.csv_field({"k": "в"}), '"{""k"":""в""}"')

    def test_reused_inventory_number_and_duplicate_inzh_do_not_overlap(self):
        db = fixtures()
        rows, stats = dbload.identifier_rows(db["animals"], {}, "2026-10-31")
        inventory = sorted((r[4], r[5]) for r in rows if r[2] == "inventory" and r[3] == "1001")
        self.assertEqual(inventory, [("2020-01-01", "2021-12-31"), ("2022-01-01", None)])
        self.assertEqual(stats["inventory_period_trimmed"], 1)
        inzh = sorted((r[4], r[5]) for r in rows if r[2] == "inzh")  # invalid "KZ 12" skipped
        self.assertEqual(inzh, [("2020-01-01", "2021-12-31"), ("2022-01-01", None)])
        self.assertEqual(stats["inzh_period_trimmed"], 1)

    def test_script_maps_ids_and_derives_state(self):
        script, report = dbload.build(fixtures())
        self.assertEqual(report["rows"]["animals"], 3)
        self.assertEqual(report["rows"]["animal_events"], 3 + 3)  # 3 births + insemination, its УЗИ, treatment; ghost dropped
        self.assertIn("RAISE EXCEPTION", script)
        self.assertNotIn("TRUNCATE", script)
        bull = dbload.uid("bull", "B1")
        self.assertIn(f'""bull_id"":""{bull}""', script)
        self.assertIn('"pregnancy_check"', script)
        self.assertIn('"2026-10-31","2026-11-04","Д","Мастит"', script)  # course end, milk withdrawal end
        self.assertNotIn('"ins-1"', script)
        self.assertTrue(script.rstrip().endswith("ANALYZE;"))

    def test_replace_mode_truncates_but_keeps_users(self):
        script, _ = dbload.build(fixtures(), replace=True)
        truncate = next(line for line in script.splitlines() if line.startswith("TRUNCATE"))
        self.assertNotIn("users", truncate)
        self.assertNotIn("groups", truncate)


if __name__ == "__main__":
    unittest.main()


class WorkbookImportTests(unittest.TestCase):
    def test_safe_name_and_guards(self):
        import os
        from unittest.mock import patch
        from boviid_ml import workbook_import as wi
        self.assertEqual(wi.safe_name("../../etc/Кейс 1.xlsx"), "Кейс 1.xlsx")
        self.assertEqual(wi.safe_name("script.sh"), "upload.xlsx")
        with patch.dict(os.environ, {"DATABASE_URL": ""}):
            with self.assertRaises(wi.ImportUnavailable):
                wi.import_workbook(b"PK..", "a.xlsx")
        with patch.dict(os.environ, {"DATABASE_URL": "postgres://x"}):
            with self.assertRaises(ValueError):
                wi.import_workbook(b"not a zip", "a.xlsx")

    def test_batch_is_upserted_for_api_uploads(self):
        script, report = dbload.build(fixtures())
        self.assertIn("ON CONFLICT (id) DO UPDATE SET status = 'done'", script)
        self.assertEqual(report["batch_id"], dbload.uid("batch", "0" * 64))
