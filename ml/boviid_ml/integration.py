"""Versioned adapter from a trusted Go database snapshot to the pure rule modules."""

from collections import defaultdict
from dataclasses import asdict, replace
from datetime import date, datetime, time
import math
from zoneinfo import ZoneInfo

from .rules.reproduction import InseminationEvent, ReproductionPolicy, evaluate_reproduction
from .rules.scc import MilkObservation, SccPolicy, evaluate_scc
from .rules.signals import CalvingEvent, SIGNALS_VERSION, Signal
from .rules.tasks import WORKFLOW_VERSION, reconcile_tasks, task_to_dict

CONTRACT_VERSION = 1
MAX_ANIMALS = 10000
MAX_EVENTS = 100000
RULES = ("high_scc", "pregnancy_check", "repeat_breeders", "expected_calving")


def identifier(value):
    if not isinstance(value, str) or not value.strip() or len(value) > 128:
        raise ValueError("Требуется непустой идентификатор до 128 символов")
    return value


def calendar_day(value):
    if not isinstance(value, str) or len(value) != 10:
        raise ValueError("Дата должна иметь формат YYYY-MM-DD")
    result = date.fromisoformat(value)
    if result.isoformat() != value:
        raise ValueError("Дата должна иметь формат YYYY-MM-DD")
    return result


def numeric(value, integer=False):
    if value is None or value == "":
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        raise ValueError("Некорректное числовое значение")
    number = float(value.replace(",", ".") if isinstance(value, str) else value)
    if not math.isfinite(number) or number < 0 or (integer and not number.is_integer()):
        raise ValueError("Требуется конечное неотрицательное число")
    return int(number) if integer else number


def evaluate_snapshot(request):
    if not isinstance(request, dict) or type(request.get("contract_version")) is not int or request["contract_version"] != CONTRACT_VERSION:
        raise ValueError("Неизвестная версия контракта")
    as_of = calendar_day(request.get("as_of"))
    animals, events = request.get("animals"), request.get("events")
    if not isinstance(animals, list) or len(animals) > MAX_ANIMALS or not isinstance(events, list) or len(events) > MAX_EVENTS:
        raise ValueError("Превышен размер снимка или отсутствуют списки")
    subjects = {}
    for animal in animals:
        if not isinstance(animal, dict):
            raise ValueError("Некорректная запись животного")
        subject = identifier(animal.get("id"))
        if subject in subjects:
            raise ValueError("Повторное животное в снимке")
        reviews = animal.get("review_ids", [])
        if not isinstance(reviews, list) or len(reviews) > MAX_EVENTS:
            raise ValueError("Некорректные основания проверки")
        subjects[subject] = [identifier(rid) for rid in reviews]
    grouped, seen = defaultdict(list), set()
    for event in events:
        if not isinstance(event, dict):
            raise ValueError("Некорректное событие")
        rid, subject = identifier(event.get("id")), identifier(event.get("animal_id"))
        if rid in seen or subject not in subjects:
            raise ValueError("Повторное событие или неизвестное животное")
        seen.add(rid)
        if event.get("type") not in {"milk_test", "insemination", "pregnancy_check", "calving"}:
            raise ValueError("Неизвестный тип события")
        day = calendar_day(event.get("event_date"))
        if not isinstance(event.get("payload"), dict) or type(event.get("review_required", False)) is not bool:
            raise ValueError("Некорректное содержимое события")
        if day <= as_of:
            grouped[subject].append((day, rid, event))

    signals, input_review = [], []
    for subject in sorted(subjects):
        observations, inseminations, calvings, checks = [], [], [], []
        blockers = defaultdict(list)
        for rid in subjects[subject]:
            for rule in RULES:
                blockers[rule].append(rid)
        for day, rid, event in sorted(grouped[subject], key=lambda row: (row[0], row[1])):
            kind, payload = event["type"], event["payload"]
            affected = RULES if kind == "calving" else (("high_scc",) if kind == "milk_test" else RULES[1:])
            try:
                if event.get("review_required"):
                    raise ValueError("unaccepted_record")
                if kind == "milk_test":
                    suspect = payload.get("suspect", False)
                    if type(suspect) is not bool:
                        raise ValueError("invalid_suspect_flag")
                    # Preserve the missing observation: never bridge a suspect/missing test.
                    observations.append(MilkObservation(rid, subject, day,
                        None if suspect else numeric(payload.get("scc_k")),
                        numeric(payload.get("days_in_milk", payload.get("dim")), integer=True)))
                elif kind == "calving":
                    calvings.append(CalvingEvent(rid, subject, day))
                elif kind == "insemination":
                    checked = calendar_day(payload["check_date"]) if payload.get("check_date") else None
                    result = payload.get("check_result")
                    if result == "":
                        result = None
                    if result not in {None, "pregnant", "open"}:
                        raise ValueError("invalid_check_result")
                    inseminations.append(InseminationEvent(rid, subject, day, checked, result))
                else:
                    result = payload.get("result")
                    if result not in {"pregnant", "open"}:
                        raise ValueError("invalid_check_result")
                    checks.append((day, rid, result))
            except (ValueError, TypeError, OverflowError):
                input_review.append({"animal_id": subject, "record_id": rid, "reason": "invalid_or_unaccepted_record"})
                for rule in affected:
                    blockers[rule].append(rid)

        # Manual checks are independent source events. Prefer their latest result over
        # the cached check fields in insemination payloads, retaining the evidence ID.
        check_evidence = defaultdict(list)
        assigned = defaultdict(list)
        for day, rid, result in checks:
            candidates = [i for i, row in enumerate(inseminations) if row.event_date <= day]
            if not candidates:
                for rule in RULES[1:]:
                    blockers[rule].append(rid)
                continue
            assigned[candidates[-1]].append((day, rid, result))
        for index, values in assigned.items():
            day, rid, result = values[-1]
            if sum(1 for check in values if check[0] == day) > 1:
                for rule in RULES[1:]:
                    blockers[rule].extend(check[1] for check in values if check[0] == day)
            row = inseminations[index]
            if row.check_date is None or row.check_date <= day or row.check_date > as_of:
                inseminations[index] = replace(row, check_date=day, check_result=result)
                check_evidence[row.id].append(rid)
        found = [evaluate_scc(subject, observations, as_of, calvings=calvings)]
        found.extend(evaluate_reproduction(subject, inseminations, calvings, as_of).values())
        for signal in found:
            if blockers[signal.rule]:
                signal = Signal(subject, signal.rule, "review_required", as_of.isoformat(),
                    ("unaccepted_database_records",), tuple(sorted(set(blockers[signal.rule]))), {"preliminary": True})
            elif signal.rule != "high_scc":
                evidence = list(signal.evidence_ids)
                for rid in signal.evidence_ids:
                    evidence.extend(check_evidence[rid])
                signal = replace(signal, evidence_ids=tuple(dict.fromkeys(evidence)))
            signals.append(signal)
    at = datetime.combine(as_of, time(12), tzinfo=ZoneInfo("Asia/Qyzylorda"))
    tasks = reconcile_tasks([], signals, at, "boviid:database")
    return {
        "contract_version": CONTRACT_VERSION,
        "signals_version": SIGNALS_VERSION,
        "workflow_version": WORKFLOW_VERSION,
        "as_of": as_of.isoformat(),
        "policy_source": "demo_defaults_not_farm_validated",
        "policies": {"scc": asdict(SccPolicy()), "reproduction": asdict(ReproductionPolicy())},
        "availability_assumption": "current_database_snapshot_event_and_check_dates",
        "signals": [dict(asdict(signal), requires_attention=signal.requires_attention) for signal in signals],
        "task_proposals": [task_to_dict(task) for task in tasks],
        "tasks_persisted": False,
        "input_review": input_review,
        "calendar_state": "not_connected_no_explicit_plans",
        "milk_state": "not_connected_actual_administrations_and_clearance_required",
    }
