"""Milk workflow decisions from confirmed records, not drug selection or ML inference."""

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import hashlib
import json
import math

RULES_VERSION = "1.0.0"


def require_time(value, name):
    if not isinstance(value, datetime) or value.tzinfo is None or value.utcoffset() is None:
        raise ValueError(f"{name}: нужны дата, время и часовой пояс")
    return value.astimezone(timezone.utc)


def iso(value):
    return require_time(value, "timestamp").isoformat() if value is not None else None


def require_id(value, name):
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{name}: нужен непустой идентификатор")


@dataclass(frozen=True)
class Administration:
    id: str
    given_at: datetime


@dataclass(frozen=True)
class Treatment:
    id: str
    animal_id: str
    started_at: datetime
    administrations: tuple[Administration, ...] = ()
    withdrawal_hours: float | None = None
    withdrawal_confirmed: bool = False
    administrations_complete: bool = False
    completed_at: datetime | None = None
    # Must change if the veterinarian changes drug, dose, route or withdrawal protocol.
    protocol_revision: str = "1"


@dataclass(frozen=True)
class Clearance:
    animal_id: str
    evidence_token: str
    approved_at: datetime
    eligible_at: datetime
    veterinarian_id: str
    combined_treatments_reviewed: bool = False


@dataclass(frozen=True)
class MilkDecision:
    animal_id: str
    state: str
    requires_separate_milk: bool | None
    earliest_review_at: str | None
    evidence_token: str
    treatment_ids: tuple[str, ...]
    reason_codes: tuple[str, ...]
    evaluated_at: str

    @property
    def clearance_recorded(self):
        return self.state == "clearance_recorded"


def evaluate_milk(animal_id, treatments, as_of, clearance=None):
    """Reflect an explicit veterinarian clearance only when its evidence is current.

    Caller supplies a trusted snapshot of records known at as_of. Future occurrences
    are excluded; this function is not a bitemporal database or clinical protocol.
    """
    require_id(animal_id, "animal_id")
    as_of = require_time(as_of, "as_of")
    rows, seen = [], set()
    for treatment in treatments:
        require_id(treatment.id, "treatment.id")
        require_id(treatment.protocol_revision, "protocol_revision")
        if treatment.animal_id != animal_id:
            raise ValueError("Передано лечение другого животного")
        if treatment.id in seen:
            raise ValueError("Повторный идентификатор лечения")
        seen.add(treatment.id)
        start = require_time(treatment.started_at, "started_at")
        if not isinstance(treatment.withdrawal_confirmed, bool) or not isinstance(treatment.administrations_complete, bool):
            raise ValueError("Признаки подтверждения должны быть логическими значениями")
        hours = treatment.withdrawal_hours
        if hours is not None and (isinstance(hours, bool) or not isinstance(hours, (int, float))
                                  or not math.isfinite(hours) or hours < 0):
            raise ValueError("Срок ожидания должен быть конечным неотрицательным числом часов")
        doses, dose_ids = [], set()
        for dose in treatment.administrations:
            require_id(dose.id, "administration.id")
            if dose.id in dose_ids:
                raise ValueError("Повторный идентификатор введения")
            dose_ids.add(dose.id)
            given = require_time(dose.given_at, "given_at")
            if given < start:
                raise ValueError("Введение препарата раньше начала лечения")
            if given <= as_of:
                doses.append((given, dose.id))
        completed = require_time(treatment.completed_at, "completed_at") if treatment.completed_at is not None else None
        if completed is not None and completed < start:
            raise ValueError("Завершение лечения раньше его начала")
        if start > as_of:
            continue
        doses.sort()
        # A future completion is not confirmation that the course is closed now.
        closed = completed if completed is not None and completed <= as_of else None
        rows.append((treatment, start, doses, closed))
    rows.sort(key=lambda r: r[0].id)
    evidence = [{"id": t.id, "started_at": iso(start), "protocol_revision": t.protocol_revision,
                 "withdrawal_hours": t.withdrawal_hours, "withdrawal_confirmed": t.withdrawal_confirmed,
                 "administrations_complete": t.administrations_complete,
                 "completed_at": iso(closed), "administrations": [{"id": did, "given_at": iso(day)} for day, did in doses]}
                for t, start, doses, closed in rows]
    payload = {"rules_version": RULES_VERSION, "animal_id": animal_id, "treatments": evidence}
    token = hashlib.sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False, allow_nan=False).encode()).hexdigest()
    treatment_ids = tuple(t.id for t, *_ in rows)

    def result(state, separate, earliest, reasons):
        return MilkDecision(animal_id, state, separate, iso(earliest), token,
                            treatment_ids, tuple(sorted(set(reasons))), iso(as_of))

    if not rows:
        return result("no_recorded_treatment", None, None, ["absence_of_records_is_not_clearance"])
    missing, blocked, ends, intervals = [], [], [], []
    for treatment, start, doses, closed in rows:
        if not treatment.withdrawal_confirmed or treatment.withdrawal_hours is None:
            missing.append("withdrawal_not_confirmed")
        if not doses:
            missing.append("actual_administrations_missing")
        if not treatment.administrations_complete:
            missing.append("administration_history_incomplete")
        if closed is None:
            blocked.append("course_not_closed")
        elif doses and doses[-1][0] > closed:
            missing.append("administration_after_completion")
        if doses and treatment.withdrawal_confirmed and treatment.withdrawal_hours is not None:
            try:
                end = doses[-1][0] + timedelta(hours=treatment.withdrawal_hours)
            except OverflowError as error:
                raise ValueError("Срок ожидания выходит за допустимый диапазон дат") from error
            ends.append(end)
            intervals.append((start, max(end, closed or as_of)))
            if as_of < end:
                blocked.append("withdrawal_not_elapsed")
    earliest = max(ends) if len(ends) == len(rows) and not missing and "course_not_closed" not in blocked else None
    # This maximum is a lower bound for review, not a combined-drug safety interval.
    combined = any(max(a[0], b[0]) <= min(a[1], b[1])
                   for i, a in enumerate(intervals) for b in intervals[i + 1:])
    if missing:
        return result("review_required", True, earliest, missing + blocked)
    if blocked:
        return result("withhold", True, earliest, blocked)
    reasons = []
    if combined:
        reasons.append("combined_treatments_require_review")
    if clearance is None:
        return result("review_required", True, earliest, reasons + ["veterinarian_clearance_missing"])
    require_id(clearance.veterinarian_id, "veterinarian_id")
    approved = require_time(clearance.approved_at, "approved_at")
    eligible = require_time(clearance.eligible_at, "eligible_at")
    if not isinstance(clearance.combined_treatments_reviewed, bool):
        raise ValueError("Подтверждение схемы лечения должно быть логическим значением")
    if clearance.animal_id != animal_id or clearance.evidence_token != token:
        reasons.append("clearance_evidence_mismatch")
    if approved > as_of or eligible > as_of:
        reasons.append("clearance_not_effective")
    latest_close = max(closed for _, _, _, closed in rows)
    if eligible < earliest or approved < eligible or approved < latest_close:
        reasons.append("clearance_before_required_review")
    if combined and clearance.combined_treatments_reviewed:
        reasons.remove("combined_treatments_require_review")
    if reasons:
        return result("review_required", True, earliest, reasons)
    return result("clearance_recorded", False, earliest, ["explicit_veterinarian_clearance"])
