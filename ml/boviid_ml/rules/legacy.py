"""Inspect imported date-only treatment courses without manufacturing administrations."""

import argparse
from collections import Counter
from datetime import date, timedelta
import hashlib
import json
from pathlib import Path
import shutil
import tempfile

from ..importer.pipeline import verify_package
from .milk import RULES_VERSION


def inspect_legacy_treatment(record, as_of):
    """Planning dates are estimates only, never a milk-clearance decision."""
    if not isinstance(as_of, date):
        raise ValueError("Нужна дата отчёта")
    data = record["data"]
    day = date.fromisoformat(data["event_date"]) if data.get("event_date") else None
    if day and day > as_of:
        return None
    match = record.get("match") or {}
    subject = match.get("registry_record_id")
    row = {"record_id": record["record_id"], "source": record["source"],
           "registry_record_id": subject, "candidate_registry_record_ids": match.get("candidate_registry_record_ids", []),
           "as_of": as_of.isoformat(), "event_date": data.get("event_date"),
           "drug": data.get("drug"), "course_days": data.get("course_days"),
           "milk_withdrawal_days": data.get("milk_withdrawal_days"),
           "state": "historical_data_review", "operational": False, "milk_clearance_confirmed": False,
           "estimated_window_end_date": None, "estimated_window_open": False,
           "reason_codes": ["actual_administrations_missing", "veterinarian_clearance_missing"],
           "upstream_issue_ids": record.get("issue_ids", [])}
    if record["status"] != "ready" or not subject:
        row["reason_codes"].append("import_review_required")
    course, withdrawal = data.get("course_days"), data.get("milk_withdrawal_days")
    if (day and isinstance(course, int) and not isinstance(course, bool) and course > 0
            and isinstance(withdrawal, int) and not isinstance(withdrawal, bool) and withdrawal >= 0):
        try:
            end = day + timedelta(days=course + withdrawal)
        except OverflowError as error:
            raise ValueError("Срок курса выходит за диапазон дат") from error
        row["estimated_window_end_date"] = end.isoformat()
        row["estimated_window_open"] = withdrawal > 0 and day <= as_of < end
        row["reason_codes"].append("planning_estimate_not_clearance")
    else:
        row["reason_codes"].append("planning_dates_incomplete")
    return row


def build_legacy_report(package, output, as_of):
    package, output = Path(package).resolve(), Path(output).resolve()
    if output == package or package in output.parents or output in package.parents:
        raise ValueError("Отчёт нужно сохранить отдельно от неизменяемого пакета")
    if output.exists():
        raise ValueError("Каталог отчёта уже существует; укажите новый путь")
    manifest = verify_package(package)
    rows, excluded_future, source_rows = [], 0, 0
    with (package / "treatments.jsonl").open(encoding="utf-8") as stream:
        for line in stream:
            source_rows += 1
            record = json.loads(line)
            row = inspect_legacy_treatment(record, as_of)
            if row is None:
                excluded_future += 1
            else:
                rows.append(row)
    planning = [r for r in rows if r["estimated_window_open"]]
    counts = Counter(code for row in rows for code in row["reason_codes"])
    report = {"rules_version": RULES_VERSION, "source_batch_id": manifest["batch_id"],
              "source_sha256": manifest["source"]["sha256"], "as_of": as_of.isoformat(),
              "scope": "Historical planning estimates only; not an operational milking list.",
              "counts": {"source_treatment_rows": source_rows, "excluded_future": excluded_future,
                         "historical_review_rows": len(rows), "estimated_open_window_rows": len(planning),
                         "confirmed_clearances": 0}, "reason_counts": dict(sorted(counts.items())), "files": {}}
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary = Path(tempfile.mkdtemp(prefix=".rules-", dir=output.parent))
    try:
        for name, records in (("historical_treatments.jsonl", rows), ("planning_list.jsonl", planning)):
            path = temporary / name
            with path.open("w", encoding="utf-8", newline="\n") as stream:
                for record in records:
                    stream.write(json.dumps(record, ensure_ascii=False, allow_nan=False, sort_keys=True) + "\n")
            report["files"][name] = {"rows": len(records), "sha256": hashlib.sha256(path.read_bytes()).hexdigest()}
        (temporary / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        temporary.rename(output)
    finally:
        if temporary.exists():
            resolved = temporary.resolve()
            if resolved.parent != output.parent or not resolved.name.startswith(".rules-"):
                raise RuntimeError("Небезопасный путь временного каталога")
            shutil.rmtree(temporary)
    return report


def main(argv=None):
    parser = argparse.ArgumentParser(description="Проверка исторических записей лечения без сервера")
    parser.add_argument("--package", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--as-of", type=date.fromisoformat, required=True, help="Дата внутри периода данных: YYYY-MM-DD")
    args = parser.parse_args(argv)
    try:
        report = build_legacy_report(args.package, args.output, args.as_of)
    except (ValueError, KeyError, TypeError, OSError) as error:
        parser.exit(1, f"Ошибка расчёта: {error}\n")
    print(json.dumps(report["counts"], ensure_ascii=False, indent=2))
    return 0
