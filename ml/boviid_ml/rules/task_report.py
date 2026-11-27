"""Prepare initial task proposals from a verified offline attention report."""

import argparse
from collections import Counter
from datetime import datetime
import hashlib
import json
from pathlib import Path
import shutil
import tempfile

from .milk import iso, require_time
from .signals import SIGNALS_VERSION, Signal
from .tasks import WORKFLOW_VERSION, reconcile_tasks, task_to_dict, task_view


def read_attention_report(directory):
    directory = Path(directory).resolve()
    report = json.loads((directory / "report.json").read_text(encoding="utf-8"))
    expected = {"signals.jsonl", "attention_list.jsonl", "input_review.jsonl"}
    if report.get("signals_version") != SIGNALS_VERSION or set(report.get("files", {})) != expected:
        raise ValueError("Неизвестная версия или состав отчёта сигналов")
    files = {}
    for name, metadata in report["files"].items():
        path = directory / name
        if hashlib.sha256(path.read_bytes()).hexdigest() != metadata["sha256"]:
            raise ValueError(f"Изменён файл отчёта: {name}")
        with path.open(encoding="utf-8") as stream:
            files[name] = [json.loads(line) for line in stream if line.strip()]
        if len(files[name]) != metadata["rows"]:
            raise ValueError(f"Нарушена сверка числа строк: {name}")
    rows = files["signals.jsonl"]
    if (len(rows) != report["totals"]["signals"]
            or len(files["attention_list.jsonl"]) != report["totals"]["attention_rows"]
            or len(files["input_review.jsonl"]) != report["totals"]["input_review_rows"]):
        raise ValueError("Нарушена итоговая сверка отчёта")
    expected_attention = [r for r in rows if r["state"] in {"attention", "review_required"}]
    if expected_attention != files["attention_list.jsonl"]:
        raise ValueError("Список внимания не соответствует исходным сигналам")
    signals, source_evidence = [], {}
    for row in rows:
        if row.get("operational") is not False or row["as_of"] != report["as_of"]:
            raise ValueError("Неверная область или дата предварительного сигнала")
        signals.append(Signal(row["registry_record_id"], row["rule"], row["state"], row["as_of"],
                              tuple(row["reason_codes"]), tuple(row["evidence_ids"]), row.get("details")))
        for evidence in row.get("source_evidence", []):
            rid = evidence["record_id"]
            if rid not in row["evidence_ids"]:
                raise ValueError("Координаты источника не относятся к основаниям сигнала")
            if rid in source_evidence and source_evidence[rid] != evidence["source"]:
                raise ValueError("Противоречащие координаты одной исходной записи")
            source_evidence[rid] = evidence["source"]
    return report, signals, source_evidence


def build_task_report(source, output, as_of):
    at = require_time(as_of, "as_of")
    source, output = Path(source).resolve(), Path(output).resolve()
    if output == source or source in output.parents or output in source.parents:
        raise ValueError("Предложения заданий нужно сохранить отдельно от исходного отчёта")
    if output.exists():
        raise ValueError("Каталог уже существует; укажите новый путь")
    source_report, signals, source_evidence = read_attention_report(source)
    namespace = "stage:" + source_report["source_batch_id"]
    tasks = reconcile_tasks([], signals, as_of, namespace)
    kinds = Counter(task.kind for task in tasks)
    roles = Counter(task.recommended_role for task in tasks)
    report = {"workflow_version": WORKFLOW_VERSION, "signals_version": source_report["signals_version"],
              "source_batch_id": source_report["source_batch_id"], "source_sha256": source_report["source_sha256"],
              "source_report_sha256": hashlib.sha256((source / "report.json").read_bytes()).hexdigest(),
              "as_of": source_report["as_of"], "evaluated_at": iso(at), "namespace": namespace,
              "scope": "Initial offline proposals; registry record IDs, no employees assigned or work recorded.",
              "operational": False, "by_kind": dict(sorted(kinds.items())), "by_recommended_role": dict(sorted(roles.items())),
              "totals": {"input_signals": len(signals), "attention_signals": source_report["totals"]["attention_rows"],
                         "proposed_tasks": len(tasks), "unassigned": len(tasks),
                         "with_due_date": sum(task.due_on is not None for task in tasks)}, "files": {}}
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary = Path(tempfile.mkdtemp(prefix=".task-proposals-", dir=output.parent))
    try:
        path = temporary / "task_proposals.jsonl"
        with path.open("w", encoding="utf-8", newline="\n") as stream:
            for task in tasks:
                view = task_view(task, as_of)
                row = {"operational": False, "task": task_to_dict(task),
                       "source_evidence": [{"record_id": rid, "source": source_evidence[rid]}
                                           for rid in task.evidence_ids if rid in source_evidence],
                       "view": {key: view[key] for key in ("overdue", "completed_late", "deferred_now", "defer_elapsed")}}
                stream.write(json.dumps(row, ensure_ascii=False, sort_keys=True, allow_nan=False) + "\n")
        report["files"][path.name] = {"rows": len(tasks), "sha256": hashlib.sha256(path.read_bytes()).hexdigest()}
        (temporary / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        temporary.rename(output)
    finally:
        if temporary.exists():
            resolved = temporary.resolve()
            if resolved.parent != output.parent or not resolved.name.startswith(".task-proposals-"):
                raise RuntimeError("Небезопасный путь временного каталога")
            shutil.rmtree(temporary)
    return report


def main(argv=None):
    parser = argparse.ArgumentParser(description="Локальные предложения заданий из отчёта сигналов")
    parser.add_argument("--signals-report", type=Path, required=True)
    parser.add_argument("--at", type=datetime.fromisoformat, required=True, help="Время с часовым поясом на дату отчёта")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args(argv)
    try:
        report = build_task_report(args.signals_report, args.output, args.at)
    except (ValueError, KeyError, TypeError, OSError) as error:
        parser.exit(1, f"Ошибка подготовки заданий: {error}\n")
    print(json.dumps({"totals": report["totals"], "by_kind": report["by_kind"]}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
