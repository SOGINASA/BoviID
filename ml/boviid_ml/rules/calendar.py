"""Calendar tasks from explicit plans; never infers a vaccine interval from an act."""

from dataclasses import dataclass
from datetime import date

from .signals import Signal, require_date, require_integer


@dataclass(frozen=True)
class ProcedureSchedule:
    id: str
    animal_id: str
    procedure_code: str
    due_on: date
    planned_on: date
    completed_on: date | None = None
    completion_available_on: date | None = None
    cancelled_on: date | None = None


def evaluate_calendar(animal_id, schedules, as_of, horizon_days=14):
    require_date(as_of, "as_of")
    require_integer(horizon_days, "horizon_days", 0)
    if not isinstance(animal_id, str) or not animal_id.strip():
        raise ValueError("Нужен идентификатор животного")
    seen, signals = set(), []
    for row in schedules:
        if row.animal_id != animal_id:
            raise ValueError("В календаре указано другое животное")
        if (not isinstance(row.id, str) or not row.id.strip() or row.id in seen
                or not isinstance(row.procedure_code, str) or not row.procedure_code.strip()):
            raise ValueError("Пустой или повторный идентификатор плана/мероприятия")
        seen.add(row.id)
        due, planned = require_date(row.due_on, "due_on"), require_date(row.planned_on, "planned_on")
        complete = require_date(row.completed_on, "completed_on") if row.completed_on is not None else None
        available = require_date(row.completion_available_on, "completion_available_on") if row.completion_available_on is not None else complete
        cancelled = require_date(row.cancelled_on, "cancelled_on") if row.cancelled_on is not None else None
        if planned > as_of:
            continue
        is_complete = complete is not None and complete <= as_of and available <= as_of
        is_cancelled = cancelled is not None and cancelled <= as_of
        if complete is None and available is not None and available <= as_of:
            state, reason = "review_required", "calendar_completion_date_missing"
        elif is_complete and is_cancelled:
            state, reason = "review_required", "calendar_completion_cancellation_conflict"
        elif is_complete:
            state, reason = "no_signal", "scheduled_procedure_completed"
        elif is_cancelled:
            state, reason = "no_signal", "scheduled_procedure_cancelled"
        elif (due - as_of).days <= horizon_days:
            state, reason = "attention", "scheduled_procedure_overdue" if due < as_of else "scheduled_procedure_due"
        else:
            state, reason = "no_signal", "scheduled_procedure_outside_window"
        signals.append(Signal(animal_id, "procedure_calendar", state, as_of.isoformat(), (reason,), (row.id,),
                              {"procedure_code": row.procedure_code, "due_on": due.isoformat(),
                               "days_remaining": (due - as_of).days, "overdue": due < as_of and not is_complete and not is_cancelled}))
    return sorted(signals, key=lambda s: (s.details["due_on"], s.evidence_ids))
