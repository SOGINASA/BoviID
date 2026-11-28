"""Build an immutable local data package for the backend team; no server/database."""

import argparse
import hashlib
import json
import shutil
import tempfile
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from uuid import NAMESPACE_URL, uuid5
from zipfile import BadZipFile

from openpyxl.utils.exceptions import InvalidFileException

from .normalize import normalize_row
from .reader import read_workbook
from .resolver import PreparedRecord, Resolver
from .schema import EVENT_SHEETS, SHEETS

VERSION = "0.1.2"
FILES = {"Реестр": "registry", "Осеменения": "inseminations", "Отёлы": "calvings",
         "Контрольные дойки": "milk_tests", "Ветжурнал": "treatments", "Ветмероприятия": "vet_procedures",
         "Перемещения": "movements", "Выбытие": "disposals", "Быки": "bulls"}


def dumps(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, sort_keys=True)


def uid(value):
    return str(uuid5(NAMESPACE_URL, "boviid:staging:" + value))


def status(record):
    required = {field for field, _, mandatory in SHEETS[record.source.sheet].values() if mandatory}
    if any(code in {"invalid_value", "formula_or_cell_error", "missing_value"}
           and field in required for code, field, _ in record.issues):
        return "rejected"
    return "review" if any(code != "inventory_reused" for code, _, _ in record.issues) else "ready"


def verify_package(package):
    package = Path(package).resolve()
    manifest = json.loads((package / "manifest.json").read_text(encoding="utf-8"))
    if manifest.get("schema_version") != 1 or manifest.get("importer_version") != VERSION:
        raise ValueError("Неизвестная версия пакета")
    required_files = {name + ".jsonl" for name in FILES.values()} | {
        "source_records.jsonl", "issues.jsonl", "review.jsonl", "source.xlsx"}
    if set(manifest["files"]) != required_files:
        raise ValueError("Неполный или неизвестный состав файлов пакета")
    for name, expected in manifest["files"].items():
        path = package / name
        if not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest() != expected["sha256"]:
            raise ValueError(f"Файл пакета отсутствует или изменён: {name}")
        if name.endswith(".jsonl"):
            with path.open(encoding="utf-8") as stream:
                count = sum(1 for line in stream if line.strip())
            if count != expected["rows"]:
                raise ValueError(f"Не совпадает число строк: {name}")
    if manifest["files"]["source.xlsx"]["sha256"] != manifest["source"]["sha256"]:
        raise ValueError("Контрольная сумма оригинала не совпадает")
    totals = manifest["totals"]
    sheet_rows = sum(s["rows"] for s in manifest["sheets"].values())
    normalized_rows = sum(manifest["files"][name + ".jsonl"]["rows"] for name in FILES.values())
    if not (totals["rows"] == sheet_rows == normalized_rows == manifest["files"]["source_records.jsonl"]["rows"]
            == sum(totals[s] for s in ("ready", "review", "rejected"))):
        raise ValueError("Нарушена сверка исходных и подготовленных строк")
    if manifest["files"]["review.jsonl"]["rows"] != totals["review"] + totals["rejected"]:
        raise ValueError("Нарушена сверка очереди разбора")
    return manifest


def build_package(input_path, output_dir, actor="local", date_order="unconfirmed"):
    if date_order not in {"unconfirmed", "day-first"}:
        raise ValueError("Неизвестная политика дат")
    if not actor.strip():
        raise ValueError("Укажите автора подготовки данных")
    input_path, output_dir = Path(input_path).resolve(), Path(output_dir).resolve()
    original = input_path.read_bytes()
    source_hash = hashlib.sha256(original).hexdigest()
    batch_id = uid(f"{VERSION}:{source_hash}:{date_order}")
    target = output_dir / batch_id
    if target == input_path or target in input_path.parents:
        raise ValueError("Исходный файл не должен находиться внутри выходного пакета")
    if target.exists():
        manifest = verify_package(target)
        if manifest["batch_id"] != batch_id or manifest["source"]["sha256"] != source_hash or manifest["date_order"] != date_order:
            raise ValueError("Существующий пакет не соответствует параметрам импорта")
        return target, manifest, True

    output_dir.mkdir(parents=True, exist_ok=True)
    temporary = Path(tempfile.mkdtemp(prefix=".building-", dir=output_dir))
    try:
        # Parse the archived snapshot, so every row comes from exactly these bytes.
        (temporary / "source.xlsx").write_bytes(original)
        sources = read_workbook(temporary / "source.xlsx")
        records = []
        for source in sources:
            data, issues, changes = normalize_row(source, date_order)
            record_id = uid(f"{batch_id}:{source.sheet}:{source.row}")
            records.append(PreparedRecord(record_id, source, data, issues, changes))
        by_sheet = defaultdict(list)
        for record in records:
            by_sheet[record.source.sheet].append(record)
        registry = by_sheet["Реестр"]
        for field, code in (("inventory", "inventory_reused"), ("inzh", "duplicate_inzh")):
            counts = Counter(r.data.get(field) for r in registry if r.data.get(field))
            for record in registry:
                value = record.data.get(field)
                if value and counts[value] > 1:
                    record.issues.append((code, field, "Идентификатор встречается у нескольких записей реестра"))
        for record in registry:
            if not record.data.get("inzh"):
                record.issues.append(("missing_inzh", "inzh", "В реестре отсутствует ИНЖ"))
        bull_codes = Counter(r.data.get("code") for r in by_sheet["Быки"] if r.data.get("code"))
        for record in by_sheet["Быки"]:
            if bull_codes[record.data.get("code")] > 1:
                record.issues.append(("duplicate_bull_code", "code", "Код быка встречается несколько раз"))

        resolver = Resolver(registry, by_sheet["Выбытие"])
        for record in registry:
            if record.id in resolver.disposal_conflicts:
                record.issues.append(("conflicting_disposals", "event_date", "Найдены противоречивые даты выбытия"))
            record.data["evidenced_disposal_date"] = resolver.ends.get(record.id)
        matches = {}
        for record in records:
            if record.source.sheet in EVENT_SHEETS:
                match = resolver.resolve(record)
                matches[record.id] = match
                if match.code:
                    record.issues.append((match.code, "animal", match.message))

        manifest = {
            "schema_version": 1, "importer_version": VERSION, "batch_id": batch_id,
            "created_at": datetime.now(timezone.utc).isoformat(), "created_by": actor,
            "source": {"file_name": input_path.name, "sha256": source_hash}, "date_order": date_order,
            "scope": "Local staging only; registry_record_id is a source row, not a production animal ID.",
            "related_references_resolved": False,
            "sheets": {}, "totals": {"rows": len(records), "ready": 0, "review": 0, "rejected": 0},
            "issues": {}, "matches": {}, "files": {},
        }
        issue_counts, match_counts = Counter(), Counter()
        handles = {}
        file_rows = Counter()

        def write(name, value):
            if name not in handles:
                handles[name] = (temporary / name).open("w", encoding="utf-8", newline="\n")
            handles[name].write(dumps(value) + "\n")
            file_rows[name] += 1

        try:
            # Empty sheets/queues still get files, making the contract predictable.
            for name in [*(value + ".jsonl" for value in FILES.values()), "source_records.jsonl", "issues.jsonl", "review.jsonl"]:
                handles[name] = (temporary / name).open("w", encoding="utf-8", newline="\n")
            for sheet in SHEETS:
                manifest["sheets"][sheet] = {"rows": 0, "ready": 0, "review": 0, "rejected": 0}
            for record in records:
                state = status(record)
                counts = manifest["sheets"][record.source.sheet]
                counts["rows"] += 1
                counts[state] += 1
                manifest["totals"][state] += 1
                source_ref = {"sheet": record.source.sheet, "row": record.source.row}
                write("source_records.jsonl", {"record_id": record.id, "source": source_ref,
                                               "raw": record.source.raw, "cell_types": record.source.types})
                issues = []
                for index, (code, field, message) in enumerate(record.issues):
                    issue = {"id": uid(f"{record.id}:{code}:{field}:{index}"), "record_id": record.id,
                             "source": source_ref, "code": code, "field": field, "message": message,
                             "severity": "info" if code == "inventory_reused" else "warning"}
                    issues.append(issue)
                    issue_counts[code] += 1
                    write("issues.jsonl", issue)
                match = matches.get(record.id)
                match_data = None
                if match:
                    match_counts[match.method if match.linked else "review"] += 1
                    match_data = {"registry_record_id": match.linked, "method": match.method,
                                  "candidate_registry_record_ids": match.candidates, "reasons": match.reasons}
                write(FILES[record.source.sheet] + ".jsonl", {
                    "record_id": record.id, "source": source_ref, "status": state, "data": record.data,
                    "changes": record.changes, "issue_ids": [i["id"] for i in issues], "match": match_data,
                })
                if state != "ready":
                    candidates = []
                    for candidate in match.candidates if match else []:
                        r = resolver.registry[candidate]
                        candidates.append({"registry_record_id": r.id,
                                           "source": {"sheet": "Реестр", "row": r.source.row}, "data": r.data})
                    write("review.jsonl", {"record_id": record.id, "source": source_ref, "status": state,
                                           "raw": record.source.raw, "issues": issues, "candidates": candidates})
        finally:
            for handle in handles.values():
                handle.close()
        manifest["issues"], manifest["matches"] = dict(sorted(issue_counts.items())), dict(sorted(match_counts.items()))
        for name in [*handles, "source.xlsx"]:
            path = temporary / name
            manifest["files"][name] = {"sha256": hashlib.sha256(path.read_bytes()).hexdigest(), "bytes": path.stat().st_size}
            if name.endswith(".jsonl"):
                manifest["files"][name]["rows"] = file_rows[name]
        (temporary / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        verify_package(temporary)
        if hashlib.sha256(input_path.read_bytes()).hexdigest() != source_hash:
            raise ValueError("Исходный файл изменился во время подготовки пакета")
        # The final directory appears only after successful reconciliation.
        temporary.rename(target)
        return target, manifest, False
    finally:
        if temporary.exists():
            resolved = temporary.resolve()
            if resolved.parent != output_dir or not resolved.name.startswith(".building-"):
                raise RuntimeError("Небезопасный путь временного каталога")
            shutil.rmtree(temporary)


def main(argv=None):
    parser = argparse.ArgumentParser(description="Подготовка локального пакета данных BoviID без сервера и БД")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--input", type=Path, help="Исходный Excel")
    group.add_argument("--verify", type=Path, help="Проверить уже созданный каталог пакета")
    parser.add_argument("--output", type=Path, default=Path("data/staged"))
    parser.add_argument("--actor", default="local")
    parser.add_argument("--date-order", choices=["unconfirmed", "day-first"], default="unconfirmed")
    args = parser.parse_args(argv)
    try:
        if args.verify:
            manifest = verify_package(args.verify)
            package, reused = args.verify, True
        else:
            package, manifest, reused = build_package(args.input, args.output, args.actor, args.date_order)
        print(json.dumps({"package": str(package), "reused": reused, "totals": manifest["totals"],
                          "matches": manifest["matches"]}, ensure_ascii=False, indent=2))
        return 0
    except (ValueError, OSError, KeyError, BadZipFile, InvalidFileException) as error:
        parser.exit(1, f"Ошибка подготовки данных: {error}\n")
