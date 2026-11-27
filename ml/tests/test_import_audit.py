import csv
import hashlib
import sys
import tempfile
import unittest
from pathlib import Path

import openpyxl

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from boviid_ml.importer.audit import audit


class ImportAuditTest(unittest.TestCase):
    def create_workbook(self, path):
        wb = openpyxl.Workbook()
        wb.remove(wb.active)
        sheets = {
            "Реестр": [
                ["Инв. №", "ИНЖ", "Кличка", "Дата рождения", "Дата поступления"],
                [123, "KZT001", "Аврора", "2020-01-01", "2022-01-01"],
                [123, "KZT002", "Аврора", "2025-01-01", None],
                [456, None, "Ада", "31.02.2025", "05/04/2025"],
            ],
            "Осеменения": [["Дата", "Инв. №", "Дата УЗИ"], ["2025-01-02", 123, None]],
            "Отёлы": [["Дата отёла", "Инв. № коровы"]],
            "Контрольные дойки": [["Animal ID", "Test date"]],
            "Ветжурнал": [
                ["Дата", "Животное", "Курс, дн.", "Ожидание по молоку, дн."],
                ["2025-01-02", "Аврора", 3, 5],
                ["2025-01-02", "456 Ада", 3, 5],
                ["2025-01-02", "=1+1", 3, 5],
            ],
            "Ветмероприятия": [["Дата", "ИНЖ"], ["2025-01-02", " KZ T001 "]],
            "Перемещения": [["Дата", "Инв. №"]],
            "Выбытие": [["Дата", "ИНЖ", "Инв. №"]],
            "Быки": [["Код"], ["B001"]],
        }
        for name, rows in sheets.items():
            sheet = wb.create_sheet(name)
            for row in rows:
                sheet.append(row)
        wb.save(path)
        wb.close()

    def test_audit_preserves_source_and_keeps_conflicts_unresolved(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            source = root / "input.xlsx"
            self.create_workbook(source)
            before = hashlib.sha256(source.read_bytes()).hexdigest()
            report = audit(source, root / "report")
            self.assertEqual(hashlib.sha256(source.read_bytes()).hexdigest(), before)
            self.assertEqual(report["total_data_rows"], 9)
            self.assertEqual(report["registry"]["inventory_values_with_multiple_rows"], 1)
            self.assertEqual(report["issue_counts"]["invalid_date"], 1)
            self.assertEqual(report["issue_counts"]["date_format_requires_confirmation"], 1)
            self.assertEqual(report["references"]["Осеменения"], {"ambiguous_reference": 1})
            self.assertEqual(report["references"]["Ветжурнал"], {
                "ambiguous_reference": 1, "candidate_requires_review": 1, "unmatched_reference": 1})
            self.assertEqual(report["references"]["Ветмероприятия"], {"single_candidate_not_verified": 1})
            with (root / "report/issues.csv").open(encoding="utf-8-sig", newline="") as stream:
                issues = list(csv.DictReader(stream))
            ambiguous = next(i for i in issues if i["sheet"] == "Ветжурнал" and i["code"] == "ambiguous_reference")
            self.assertEqual(ambiguous["candidate_registry_rows"], "2;3")
            formula = next(i for i in issues if i["code"] == "formula_requires_review")
            self.assertEqual(formula["source_value"], "'=1+1")
            original_reports = [(root / "report" / name).read_bytes() for name in ("profile.json", "issues.csv")]
            audit(source, root / "report")
            self.assertEqual(original_reports, [(root / "report" / name).read_bytes() for name in ("profile.json", "issues.csv")])

    def test_missing_sheet_does_not_produce_success_report(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            source = root / "input.xlsx"
            self.create_workbook(source)
            wb = openpyxl.load_workbook(source)
            del wb["Быки"]
            wb.save(source)
            wb.close()
            with self.assertRaisesRegex(ValueError, "Missing required sheet"):
                audit(source, root / "report")
            self.assertFalse((root / "report").exists())


if __name__ == "__main__":
    unittest.main()
