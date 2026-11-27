"""Read-only workbook audit. Requires openpyxl; never changes the input file."""

import argparse
import csv
import hashlib
import json
import re
from collections import Counter, defaultdict
from datetime import date, datetime
from pathlib import Path

import openpyxl


EXPECTED = {
    "Реестр": ["Инв. №", "ИНЖ", "Кличка", "Дата рождения", "Дата поступления"],
    "Осеменения": ["Дата", "Инв. №", "Дата УЗИ"],
    "Отёлы": ["Дата отёла", "Инв. № коровы"],
    "Контрольные дойки": ["Animal ID", "Test date"],
    "Ветжурнал": ["Дата", "Животное", "Курс, дн.", "Ожидание по молоку, дн."],
    "Ветмероприятия": ["Дата", "ИНЖ"],
    "Перемещения": ["Дата", "Инв. №"],
    "Выбытие": ["Дата", "ИНЖ", "Инв. №"],
    "Быки": ["Код"],
}
DATE_COLUMNS = {"Дата", "Дата рождения", "Дата поступления", "Дата УЗИ", "Дата отёла", "Test date"}
REFERENCES = {
    "Осеменения": ("Инв. №", "inventory"),
    "Отёлы": ("Инв. № коровы", "inventory"),
    "Контрольные дойки": ("Animal ID", "inventory"),
    "Ветжурнал": ("Животное", "mixed"),
    "Ветмероприятия": ("ИНЖ", "tag"),
    "Перемещения": ("Инв. №", "inventory"),
    "Выбытие": ("ИНЖ", "tag"),
}


def identifier(value):
    if value is None or str(value).strip() == "":
        return ""
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if float(value).is_integer():
            return str(int(value))
    return str(value).strip()


def tag(value):
    return re.sub(r"\s+", "", identifier(value)).upper()


def parse_date(value):
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    for fmt in ("%Y-%m-%d", "%d.%m.%Y", "%d.%m.%y", "%d/%m/%Y", "%Y-%m-%d %H:%M:%S"):
        try:
            return datetime.strptime(str(value).strip(), fmt).date()
        except ValueError:
            continue
    raise ValueError(f"Unsupported date: {value!r}")


def audit(input_path, output_dir):
    input_path = Path(input_path).resolve()
    output_dir = Path(output_dir).resolve()
    if input_path == output_dir or output_dir in input_path.parents:
        raise ValueError("Output must not contain the source workbook")
    original_hash = hashlib.sha256(input_path.read_bytes()).hexdigest()
    wb = openpyxl.load_workbook(input_path, read_only=True, data_only=False)
    tables, issues = {}, []

    def issue(sheet, row, column, code, value, candidates=()):
        issues.append({"sheet": sheet, "row": row, "column": column,
                       "code": code, "source_value": identifier(value),
                       "candidate_registry_rows": ";".join(map(str, candidates))})

    try:
        for sheet in wb:
            if sheet.title == "Описание":
                continue
            nonempty = ((i, list(r)) for i, r in enumerate(sheet.iter_rows(values_only=True), 1)
                        if any(v is not None and str(v).strip() for v in r))
            first = next(nonempty, None)
            if first is None:
                issue(sheet.title, "", "", "empty_sheet", "")
                continue
            headers = [str(v).strip() if v is not None else "" for v in first[1]]
            if len(set(headers)) != len(headers) or "" in headers:
                raise ValueError(f"Invalid or duplicate headers in {sheet.title}")
            rows = []
            for number, values in nonempty:
                if len(values) > len(headers) and any(v is not None for v in values[len(headers):]):
                    raise ValueError(f"Data outside header in {sheet.title}:{number}")
                values = values[:len(headers)] + [None] * max(0, len(headers) - len(values))
                record = dict(zip(headers, values))
                rows.append((number, record))
                for column, value in record.items():
                    if isinstance(value, str) and value.startswith("="):
                        issue(sheet.title, number, column, "formula_requires_review", value)
                    elif column in DATE_COLUMNS and identifier(value):
                        try:
                            parse_date(value)
                            slash = re.fullmatch(r"(\d{1,2})/(\d{1,2})/(\d{4})", identifier(value))
                            if slash and int(slash[1]) <= 12 and int(slash[2]) <= 12 and slash[1] != slash[2]:
                                issue(sheet.title, number, column, "date_format_requires_confirmation", value)
                        except ValueError:
                            issue(sheet.title, number, column, "invalid_date", value)
            tables[sheet.title] = (headers, rows)
        for sheet, columns in EXPECTED.items():
            if sheet not in tables:
                raise ValueError(f"Missing required sheet: {sheet}")
            missing = set(columns) - set(tables[sheet][0])
            if missing:
                raise ValueError(f"Missing columns in {sheet}: {sorted(missing)}")
    finally:
        wb.close()

    inventory, tags, names = defaultdict(list), defaultdict(list), defaultdict(list)
    registry = tables["Реестр"][1]
    for number, row in registry:
        for column, index, normalizer in (("Инв. №", inventory, identifier), ("ИНЖ", tags, tag)):
            key = normalizer(row[column])
            if key:
                index[key].append(number)
            else:
                issue("Реестр", number, column, "missing_identifier", row[column])
        if identifier(row["Кличка"]):
            names[identifier(row["Кличка"]).casefold()].append(number)
    for column, index in (("Инв. №", inventory), ("ИНЖ", tags)):
        for key, numbers in index.items():
            if len(numbers) > 1:
                for number in numbers:
                    issue("Реестр", number, column, "identifier_conflict", key, numbers)

    reference_counts = {}
    for sheet, (column, kind) in REFERENCES.items():
        counts = Counter()
        for number, row in tables[sheet][1]:
            value = row[column]
            key = tag(value) if kind == "tag" else identifier(value)
            candidates = (tags if kind == "tag" else inventory).get(key, [])
            extracted = False
            if kind == "mixed" and not candidates:
                match = re.fullmatch(r"(\d+)\s+.+", key)
                candidates = inventory.get(match.group(1), []) if match else names.get(key.casefold(), [])
                extracted = bool(candidates)
            if not key:
                code = "missing_reference"
            elif not candidates:
                code = "unmatched_reference"
            elif len(candidates) > 1:
                code = "ambiguous_reference"
            elif extracted:
                code = "candidate_requires_review"
            else:
                code = "single_candidate_not_verified"
            counts[code] += 1
            if code != "single_candidate_not_verified":
                issue(sheet, number, column, code, value, candidates)
        reference_counts[sheet] = dict(sorted(counts.items()))

    profile = {
        "source_name": input_path.name,
        "source_sha256": original_hash,
        "total_data_rows": sum(len(rows) for _, rows in tables.values()),
        "sheets": {},
        "registry": {
            "inventory_values_with_multiple_rows": sum(len(v) > 1 for v in inventory.values()),
            "normalized_tag_values_with_multiple_rows": sum(len(v) > 1 for v in tags.values()),
        },
        "references": reference_counts,
        "issue_counts": dict(sorted(Counter(i["code"] for i in issues).items())),
        "scope": "Candidate lookup only; no temporal resolution, merging, or production import.",
    }
    for sheet, (headers, rows) in tables.items():
        profile["sheets"][sheet] = {
            "rows": len(rows),
            "blank_cells": {h: sum(not identifier(r[h]) for _, r in rows) for h in headers},
            "exact_duplicate_rows": sum(n - 1 for n in Counter(tuple(r[h] for h in headers) for _, r in rows).values() if n > 1),
        }
    if hashlib.sha256(input_path.read_bytes()).hexdigest() != original_hash:
        raise RuntimeError("Source workbook changed during audit; reports were not written")
    output_dir.mkdir(parents=True, exist_ok=True)
    (output_dir / "profile.json").write_text(json.dumps(profile, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    with (output_dir / "issues.csv").open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=["sheet", "row", "column", "code", "source_value", "candidate_registry_rows"])
        writer.writeheader()
        # Avoid interpreting source strings as formulas when opening the CSV in Excel.
        for item in issues:
            writer.writerow({k: "'" + v if isinstance(v, str) and v.startswith(("=", "+", "-", "@")) else v
                             for k, v in item.items()})
    return profile


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=Path("data/import_audit"))
    args = parser.parse_args()
    result = audit(args.input, args.output)
    print(json.dumps({"rows": result["total_data_rows"], "issues": result["issue_counts"],
                      "output": str(args.output.resolve())}, ensure_ascii=False, indent=2))
