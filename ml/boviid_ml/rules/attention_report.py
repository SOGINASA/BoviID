"""Offline screening report from the immutable stage package; no API or database."""

import argparse
from collections import Counter, defaultdict
from dataclasses import asdict
from datetime import date
import hashlib
import json
from pathlib import Path
import shutil
import tempfile

from ..importer.pipeline import verify_package
from .calendar import ProcedureSchedule, evaluate_calendar
from .reproduction import InseminationEvent, ReproductionPolicy, evaluate_reproduction
from .scc import MilkObservation, SccPolicy, evaluate_scc
from .signals import CalvingEvent, SIGNALS_VERSION, Signal, require_date, require_integer


def read_jsonl(path):
    with Path(path).open(encoding="utf-8") as stream:
        return [json.loads(line) for line in stream if line.strip()]


def policy_from_file(path):
    raw = json.loads(Path(path).read_text(encoding="utf-8")) if path else {}
    unknown = set(raw) - {"scc", "reproduction", "calendar_horizon_days"}
    if unknown:
        raise ValueError(f"Неизвестные настройки: {sorted(unknown)}")
    scc = SccPolicy(**raw.get("scc", {}))
    reproduction = ReproductionPolicy(**raw.get("reproduction", {}))
    horizon = raw.get("calendar_horizon_days", 14)
    scc.validate()
    reproduction.validate()
    require_integer(horizon, "calendar_horizon_days", 0)
    return scc, reproduction, horizon


def load_schedules(path):
    schedules = []
    if path is None:
        return schedules
    for raw in read_jsonl(path):
        for field in ("due_on", "planned_on", "completed_on", "completion_available_on", "cancelled_on"):
            if raw.get(field) is not None:
                raw[field] = date.fromisoformat(raw[field])
        schedules.append(ProcedureSchedule(**raw))
    return schedules


def build_attention_report(package, output, as_of, policy_path=None, schedules_path=None):
    require_date(as_of, "as_of")
    package, output = Path(package).resolve(), Path(output).resolve()
    if output == package or package in output.parents or output in package.parents:
        raise ValueError("Отчёт должен находиться отдельно от исходного пакета")
    if output.exists():
        raise ValueError("Каталог отчёта уже существует; укажите новый путь")
    for source in (policy_path, schedules_path):
        if source and (output == Path(source).resolve() or output in Path(source).resolve().parents):
            raise ValueError("Входные настройки не должны находиться внутри выходного отчёта")
    manifest = verify_package(package)
    scc_policy, repro_policy, calendar_horizon = policy_from_file(policy_path)
    registry = read_jsonl(package / "registry.jsonl")
    registry_by_id = {r["record_id"]: r for r in registry}
    sources = dict((r["record_id"], r["source"]) for r in registry)
    schedules = load_schedules(schedules_path)
    schedules_by_subject = defaultdict(list)
    for schedule in schedules:
        if schedule.animal_id not in registry_by_id:
            raise ValueError("План мероприятия ссылается на неизвестную строку реестра")
        schedules_by_subject[schedule.animal_id].append(schedule)
    grouped = {name: defaultdict(list) for name in ("milk_tests", "inseminations", "calvings")}
    blockers = defaultdict(list)
    input_review, input_counts = [], {}
    for name in grouped:
        rows = read_jsonl(package / (name + ".jsonl"))
        counts = Counter(source_rows=len(rows), usable_rows=0, future_rows=0, review_rows=0)
        for record in rows:
            rid, data = record["record_id"], record["data"]
            sources[rid] = record["source"]
            day = date.fromisoformat(data["event_date"]) if data.get("event_date") else None
            if day and day > as_of:
                counts["future_rows"] += 1
                continue
            match = record.get("match") or {}
            subject = match.get("registry_record_id")
            if record["status"] != "ready" or not subject or day is None:
                counts["review_rows"] += 1
                candidates = set(match.get("candidate_registry_record_ids", []))
                if subject:
                    candidates.add(subject)
                input_review.append({"record_id": rid, "source": record["source"], "event_date": data.get("event_date"),
                                     "candidate_registry_record_ids": sorted(candidates),
                                     "upstream_issue_ids": record.get("issue_ids", []), "reason": "unaccepted_stage_record"})
                for candidate in candidates:
                    blockers[candidate].append((name, day, rid))
                continue
            if subject not in registry_by_id:
                raise ValueError("Событие ссылается на неизвестную строку реестра")
            grouped[name][subject].append(record)
            counts["usable_rows"] += 1
        if counts["source_rows"] != counts["usable_rows"] + counts["future_rows"] + counts["review_rows"]:
            raise RuntimeError("Нарушена сверка входных записей")
        input_counts[name] = dict(counts)

    signals, scope_counts = [], Counter()
    scc_window = scc_policy.max_age_days + scc_policy.max_gap_days * (scc_policy.consecutive - 1)
    for record in registry:
        subject, data = record["record_id"], record["data"]
        birth = date.fromisoformat(data["birth_date"]) if data.get("birth_date") else None
        arrival = date.fromisoformat(data["arrival_date"]) if data.get("arrival_date") else None
        disposal = date.fromisoformat(data["evidenced_disposal_date"]) if data.get("evidenced_disposal_date") else None
        if (birth and birth > as_of) or (arrival and arrival > as_of):
            scope_counts["registry_future"] += 1
            continue
        if disposal and disposal < as_of:
            scope_counts["registry_disposed_by_dated_evidence"] += 1
            continue
        scope_counts["registry_in_scope"] += 1
        calvings = [CalvingEvent(r["record_id"], subject, date.fromisoformat(r["data"]["event_date"]))
                    for r in grouped["calvings"][subject]]
        boundary = max((c.event_date for c in calvings), default=None)
        observations = [MilkObservation(r["record_id"], subject, date.fromisoformat(r["data"]["event_date"]),
                                         r["data"].get("scc_k"), r["data"].get("days_in_milk"))
                        for r in grouped["milk_tests"][subject]]
        inseminations = [InseminationEvent(r["record_id"], subject, date.fromisoformat(r["data"]["event_date"]),
                                           date.fromisoformat(r["data"]["check_date"]) if r["data"].get("check_date") else None,
                                           r["data"].get("check_result"))
                          for r in grouped["inseminations"][subject]]
        scc_block, repro_block = [], []
        for name, day, rid in blockers[subject]:
            if name in {"milk_tests", "calvings"} and (day is None or (as_of - day).days <= scc_window):
                scc_block.append(rid)
            if name in {"inseminations", "calvings"} and (day is None or boundary is None or day >= boundary):
                repro_block.append(rid)

        def blocked(rule, ids, code):
            return Signal(subject, rule, "review_required", as_of.isoformat(), (code,), tuple(sorted(set(ids))),
                          {"preliminary": True})

        if record["status"] != "ready":
            signals.extend(blocked(rule, [subject], "registry_review_required")
                           for rule in ("high_scc", "pregnancy_check", "repeat_breeders", "expected_calving"))
        else:
            signals.append(blocked("high_scc", scc_block, "unaccepted_record_in_scc_window") if scc_block
                           else evaluate_scc(subject, observations, as_of, scc_policy, calvings))
            if repro_block:
                signals.extend(blocked(rule, repro_block, "unaccepted_record_in_reproduction_cycle")
                               for rule in ("pregnancy_check", "repeat_breeders", "expected_calving"))
            else:
                signals.extend(evaluate_reproduction(subject, inseminations, calvings, as_of, repro_policy).values())
        signals.extend(evaluate_calendar(subject, schedules_by_subject[subject], as_of, calendar_horizon))
    # Validate plans even for subjects outside this historical report's scope.
    for subject in schedules_by_subject:
        evaluate_calendar(subject, schedules_by_subject[subject], as_of, calendar_horizon)
    source_counts = Counter((s.rule, s.state) for s in signals)
    serialized, attention = [], []
    for signal in sorted(signals, key=lambda s: (s.rule, s.animal_id, s.evidence_ids)):
        row = asdict(signal)
        row["registry_record_id"] = row.pop("animal_id")
        row["source_evidence"] = [{"record_id": rid, "source": sources[rid]} for rid in signal.evidence_ids if rid in sources]
        row["requires_attention"] = signal.requires_attention
        row["operational"] = False
        serialized.append(row)
        if signal.requires_attention:
            attention.append(row)
    report = {"signals_version": SIGNALS_VERSION, "source_batch_id": manifest["batch_id"],
              "source_sha256": manifest["source"]["sha256"], "as_of": as_of.isoformat(),
              "scope": "Preliminary screening of registry records; not diagnoses or a reconstructed herd census.",
              "availability_assumption": "Event date and check date are availability proxies; the workbook has no entry timestamps.",
              "policy_source": "provided_file" if policy_path else "demo_defaults_not_farm_validated",
              "policies": {"scc": asdict(scc_policy), "reproduction": asdict(repro_policy), "calendar_horizon_days": calendar_horizon},
              "calendar": {"provided_schedules": len(schedules), "state": "explicit_plans_only" if schedules_path else "no_explicit_schedule_provided"},
              "registry_scope": dict(scope_counts), "inputs": input_counts,
              "signal_counts": {rule: {state: n for (key, state), n in source_counts.items() if key == rule}
                                for rule in sorted({s.rule for s in signals})},
              "totals": {"signals": len(signals), "attention_rows": len(attention), "input_review_rows": len(input_review)},
              "files": {}}
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary = Path(tempfile.mkdtemp(prefix=".signals-", dir=output.parent))
    try:
        for name, records in (("signals.jsonl", serialized), ("attention_list.jsonl", attention), ("input_review.jsonl", input_review)):
            path = temporary / name
            with path.open("w", encoding="utf-8", newline="\n") as stream:
                for row in records:
                    stream.write(json.dumps(row, ensure_ascii=False, sort_keys=True, allow_nan=False) + "\n")
            report["files"][name] = {"rows": len(records), "sha256": hashlib.sha256(path.read_bytes()).hexdigest()}
        (temporary / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        temporary.rename(output)
    finally:
        if temporary.exists():
            resolved = temporary.resolve()
            if resolved.parent != output.parent or not resolved.name.startswith(".signals-"):
                raise RuntimeError("Небезопасный путь временного каталога")
            shutil.rmtree(temporary)
    return report


def main(argv=None):
    parser = argparse.ArgumentParser(description="Локальные сигналы SCC, воспроизводства и календаря")
    parser.add_argument("--package", type=Path, required=True)
    parser.add_argument("--as-of", type=date.fromisoformat, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--policy", type=Path)
    parser.add_argument("--schedules", type=Path)
    args = parser.parse_args(argv)
    try:
        report = build_attention_report(args.package, args.output, args.as_of, args.policy, args.schedules)
    except (ValueError, TypeError, KeyError, OSError) as error:
        parser.exit(1, f"Ошибка расчёта сигналов: {error}\n")
    print(json.dumps({"totals": report["totals"], "signal_counts": report["signal_counts"], "calendar": report["calendar"]},
                     ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
