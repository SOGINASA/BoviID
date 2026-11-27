"""Synthetic fixtures only; no customer workbook is needed by these tests."""

import json
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

import openpyxl

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from boviid_ml.importer.normalize import normalize_date, normalize_row, normalize_tag
from boviid_ml.importer.pipeline import build_package, verify_package
from boviid_ml.importer.reader import SourceRow, read_workbook
from boviid_ml.importer.resolver import PreparedRecord, Resolver
from boviid_ml.importer.schema import SHEETS


def source(sheet, row, **values):
    raw = {header: None for header in SHEETS[sheet]}
    raw.update(values)
    return SourceRow(sheet, row, raw, {header: "s" for header in raw})


def registry(rid, inventory, inzh, name, birth, arrival=None):
    return PreparedRecord(rid, source("Реестр", 2), {
        "inventory": inventory, "inzh": inzh, "name": name,
        "birth_date": birth, "arrival_date": arrival,
    }, [], [])


def event(rid, day, inv=None, inzh=None, animal_raw=None, sheet="Ветжурнал"):
    return PreparedRecord(rid, source(sheet, 2), {
        "inventory": inv, "inzh": inzh, "animal_raw": animal_raw, "event_date": day,
    }, [], [])


def make_workbook(path, extra_rows=None):
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    rows = {
        "Реестр": [{"Инв. №": 101, "ИНЖ": "KZT001", "Кличка": "Ада", "Пол": "тёлка",
                    "Порода": "Голштинская", "Дата рождения": datetime(2020, 1, 1),
                    "Происхождение": "собственного воспроизводства", "Статус": "в стаде"}],
        "Ветжурнал": [{"Дата": "2025-01-02", "Животное": 101, "Диагноз": "Тестовая запись",
                       "Препарат": "Тестовый препарат", "Курс, дн.": 3, "Ожидание по молоку, дн.": 0}],
    }
    for name, headers in SHEETS.items():
        ws = wb.create_sheet(name)
        ws.append(list(headers))
        for values in rows.get(name, []) + (extra_rows or {}).get(name, []):
            ws.append([values.get(header) for header in headers])
    wb.save(path)
    wb.close()


def load_jsonl(path):
    with Path(path).open(encoding="utf-8") as stream:
        return [json.loads(line) for line in stream]


class NormalizationTests(unittest.TestCase):
    def test_aliases_are_explicit_and_unfamiliar_values_remain_visible(self):
        src = source("Реестр", 2, **{"Инв. №": 101, "ИНЖ": "KZT001", "Пол": "тёлка",
                     "Порода": "голшт.", "Дата рождения": "2020-01-01", "Статус": "в стаде",
                     "Происхождение": "собственного воспроизводства", "Группа": "Дойная гр. 1", "Мать": "KZT009"})
        data, issues, _ = normalize_row(src)
        self.assertEqual(data["breed"], "Голштинская")
        self.assertEqual(data["group"], "Дойное 1")
        self.assertEqual(data["dam_raw"], "KZT009")
        self.assertFalse(issues)
        src.raw["Группа"] = "Новая группа"
        data, issues, _ = normalize_row(src)
        self.assertEqual(data["group"], "Новая группа")
        self.assertEqual(issues[0][0], "unknown_dictionary_value")

    def test_dates_require_explicit_policy_and_reject_impossible_days(self):
        with self.assertRaises(ValueError):
            normalize_date("05/04/2025")
        self.assertEqual(normalize_date("05/04/2025", "day-first"), "2025-04-05")
        self.assertEqual(normalize_date("21/04/2025"), "2025-04-21")
        self.assertEqual(normalize_date("2025-04-21T00:00:00"), "2025-04-21")
        with self.assertRaises(ValueError):
            normalize_date("31.02.2025")

    def test_leading_zero_identifiers_and_missing_values_are_preserved(self):
        src = source("Осеменения", 7, **{"Дата": "2025-01-02", "Инв. №": "00101", "Бык": "B001"})
        data, issues, _ = normalize_row(src)
        self.assertEqual(data["inventory"], "00101")
        self.assertIsNone(data["sexed"])
        self.assertFalse(issues)
        self.assertEqual(normalize_tag(" kz t001 "), "KZT001")
        self.assertEqual(normalize_tag("T001"), "T001")

    def test_treatment_zero_wait_is_not_a_milk_clearance(self):
        src = source("Ветжурнал", 9, **{"Дата": "2025-01-02", "Животное": 101,
                     "Диагноз": "Тест", "Препарат": "Тест", "Курс, дн.": 3, "Ожидание по молоку, дн.": 0})
        data, issues, _ = normalize_row(src)
        self.assertEqual(data["milk_withdrawal_days"], 0)
        self.assertFalse(data["milk_clearance_confirmed"])
        self.assertFalse(data["administration_history_known"])
        self.assertFalse(issues)
        src.raw["Курс, дн."] = 1.5
        data, issues, _ = normalize_row(src)
        self.assertIsNone(data["course_days"])
        self.assertIn("invalid_value", [issue[0] for issue in issues])


class ResolverTests(unittest.TestCase):
    def setUp(self):
        self.old = registry("old", "101", "KZT001", "Ада", "2020-01-01")
        self.new = registry("new", "101", "KZT002", "Ада", "2024-01-01")

    def test_reused_inventory_is_not_resolved_by_latest_registry_row(self):
        resolver = Resolver([self.old, self.new], [])
        self.assertEqual(resolver.resolve(event("e", "2023-01-01", animal_raw="101")).linked, "old")
        match = resolver.resolve(event("e", "2025-01-01", animal_raw="101"))
        self.assertIsNone(match.linked)
        self.assertEqual(set(match.candidates), {"old", "new"})

    def test_independent_disposal_bounds_and_same_day_ambiguity(self):
        disposal = event("d", "2024-03-01", "101", "KZT001", sheet="Выбытие")
        resolver = Resolver([self.old, self.new], [disposal])
        self.assertEqual(resolver.resolve(event("e", "2025-01-01", animal_raw="101")).linked, "new")
        self.assertIsNone(resolver.resolve(event("e", "2024-03-01", animal_raw="101")).linked)

    def test_conflicting_tag_and_inventory_do_not_supply_a_disposal_bound(self):
        other = registry("other", "102", "KZT003", "Белка", "2020-01-01")
        disposal = event("d", "2024-03-01", "102", "KZT001", sheet="Выбытие")
        resolver = Resolver([self.old, other], [disposal])
        self.assertNotIn("old", resolver.ends)
        self.assertEqual(resolver.resolve(disposal).code, "identifier_disagreement")

    def test_unknown_tag_does_not_fall_back_silently_to_inventory(self):
        resolver = Resolver([self.old], [])
        match = resolver.resolve(event("d", "2024-03-01", "101", "T001", sheet="Выбытие"))
        self.assertEqual(match.code, "identifier_disagreement")
        self.assertIsNone(match.linked)

    def test_names_require_review_and_mixed_name_must_agree(self):
        resolver = Resolver([self.old], [])
        self.assertEqual(resolver.resolve(event("e", "2023-01-01", animal_raw="Ада")).code, "name_requires_review")
        self.assertEqual(resolver.resolve(event("e", "2023-01-01", animal_raw="101 Белка")).code, "mixed_name_disagreement")
        self.assertEqual(resolver.resolve(event("e", "2023-01-01", animal_raw="101 АДА")).linked, "old")

    def test_no_match_before_arrival_or_without_confirmed_event_date(self):
        self.old.data["arrival_date"] = "2022-01-01"
        resolver = Resolver([self.old], [])
        self.assertEqual(resolver.resolve(event("e", "2021-01-01", animal_raw="101")).code, "outside_lifetime")
        self.assertEqual(resolver.resolve(event("e", None, animal_raw="101")).code, "matching_date_required")

    def test_contradictory_disposal_dates_do_not_choose_an_arbitrary_bound(self):
        rows = [event("d1", "2023-01-01", "101", "KZT001", sheet="Выбытие"),
                event("d2", "2024-01-01", "101", "KZT001", sheet="Выбытие")]
        resolver = Resolver([self.old], rows)
        self.assertNotIn("old", resolver.ends)
        self.assertEqual(resolver.resolve(event("e", "2025-01-01", animal_raw="101")).code, "conflicting_disposals")


class PackageTests(unittest.TestCase):
    def test_all_rows_have_provenance_and_repeat_run_does_not_change_package(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            source_path = root / "source.xlsx"
            make_workbook(source_path)
            original = source_path.read_bytes()
            package, manifest, reused = build_package(source_path, root / "out", actor="test")
            self.assertFalse(reused)
            self.assertEqual(manifest["totals"], {"rows": 2, "ready": 2, "review": 0, "rejected": 0})
            raw = load_jsonl(package / "source_records.jsonl")
            self.assertEqual(len(raw), 2)
            self.assertEqual(raw[0]["source"], {"sheet": "Реестр", "row": 2})
            self.assertEqual(raw[0]["cell_types"]["Дата рождения"], "datetime")
            treatment = load_jsonl(package / "treatments.jsonl")[0]
            self.assertEqual(treatment["match"]["registry_record_id"], raw[0]["record_id"])
            self.assertEqual((package / "source.xlsx").read_bytes(), original)
            self.assertEqual(source_path.read_bytes(), original)
            before = (package / "manifest.json").read_bytes()
            again, _, reused = build_package(source_path, root / "out", actor="different-user")
            self.assertTrue(reused)
            self.assertEqual(again, package)
            self.assertEqual((package / "manifest.json").read_bytes(), before)
            self.assertEqual(len(list((root / "out").iterdir())), 1)

    def test_ambiguous_dates_create_review_rows_and_policy_is_a_separate_package(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            path = root / "source.xlsx"
            make_workbook(path, {"Перемещения": [{"Дата": "05/04/2025", "Инв. №": 101}]})
            package, manifest, _ = build_package(path, root / "out")
            self.assertEqual(manifest["totals"]["rows"], 3)
            self.assertEqual(manifest["totals"]["review"], 1)
            self.assertEqual(load_jsonl(package / "review.jsonl")[0]["source"], {"sheet": "Перемещения", "row": 2})
            second, report, _ = build_package(path, root / "out", date_order="day-first")
            self.assertNotEqual(package, second)
            self.assertEqual(report["totals"]["ready"], 3)

    def test_formula_is_preserved_and_rejected_without_evaluation(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            path = root / "source.xlsx"
            make_workbook(path, {"Ветжурнал": [{"Дата": "=TODAY()", "Животное": 101,
                           "Диагноз": "Тест", "Препарат": "Тест", "Курс, дн.": 3, "Ожидание по молоку, дн.": 0}]})
            package, report, _ = build_package(path, root / "out")
            self.assertEqual(report["totals"]["rejected"], 1)
            raw = load_jsonl(package / "source_records.jsonl")[-1]
            self.assertEqual(raw["raw"]["Дата"], "=TODAY()")
            self.assertEqual(raw["cell_types"]["Дата"], "f")

    def test_failed_build_does_not_publish_a_partial_package(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            path = root / "source.xlsx"
            make_workbook(path)
            with patch("boviid_ml.importer.pipeline.normalize_row", side_effect=ValueError("test failure")):
                with self.assertRaises(ValueError):
                    build_package(path, root / "out")
            self.assertEqual(list((root / "out").iterdir()), [])

    def test_damaged_package_is_not_overwritten_by_a_repeat_run(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            path = root / "source.xlsx"
            make_workbook(path)
            package, _, _ = build_package(path, root / "out")
            (package / "treatments.jsonl").write_text("damaged", encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "изменён"):
                verify_package(package)
            with self.assertRaises(ValueError):
                build_package(path, root / "out")
            self.assertEqual((package / "treatments.jsonl").read_text(encoding="utf-8"), "damaged")

    def test_reader_fails_on_missing_sheet_instead_of_omitting_it(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "source.xlsx"
            make_workbook(path)
            wb = openpyxl.load_workbook(path)
            del wb["Отёлы"]
            wb.save(path)
            wb.close()
            with self.assertRaisesRegex(ValueError, "Отсутствуют листы"):
                read_workbook(path)


if __name__ == "__main__":
    unittest.main()
