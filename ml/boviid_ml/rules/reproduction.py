"""Reproductive follow-up from confirmed observations available at a date."""

from collections import Counter
from dataclasses import dataclass
from datetime import date, timedelta

from .signals import Signal, require_date, require_integer, visible_events


@dataclass(frozen=True)
class ReproductionPolicy:
    repeat_attempts: int = 3
    check_from_days: int = 30
    check_to_days: int = 40
    gestation_days: int = 280
    calving_horizon_days: int = 30
    calving_overdue_days: int = 14
    pregnancy_history_limit_days: int = 300

    def validate(self):
        for name in self.__dataclass_fields__:
            require_integer(getattr(self, name), name, 0 if name in {"calving_horizon_days", "calving_overdue_days"} else 1)
        if self.check_from_days > self.check_to_days:
            raise ValueError("Начало окна УЗИ позже его конца")
        if self.pregnancy_history_limit_days <= self.gestation_days:
            raise ValueError("Граница проверки истории должна превышать плановую стельность")


@dataclass(frozen=True)
class InseminationEvent:
    id: str
    animal_id: str
    event_date: date
    check_date: date | None = None
    check_result: str | None = None
    available_on: date | None = None
    check_available_on: date | None = None


def evaluate_reproduction(animal_id, inseminations, calvings, as_of, policy=None):
    policy = policy or ReproductionPolicy()
    policy.validate()
    rows = visible_events(animal_id, inseminations, as_of)
    births = visible_events(animal_id, calvings, as_of)
    boundary = births[-1].event_date if births else None
    if boundary:
        rows = [r for r in rows if r.event_date >= boundary]
    rules = ("pregnancy_check", "repeat_breeders", "expected_calving")

    def signal(rule, state, reason, evidence=(), details=None):
        ids = [r.id for r in evidence]
        if births:
            ids.append(births[-1].id)
        return Signal(animal_id, rule, state, as_of.isoformat(), (reason,), tuple(dict.fromkeys(ids)), details)

    def all_rules(state, reason):
        return {rule: signal(rule, state, reason, rows) for rule in rules}

    if not rows:
        return all_rules("insufficient_data", "no_inseminations_in_current_cycle")
    if boundary and any(r.event_date == boundary for r in rows):
        return all_rules("review_required", "calving_and_insemination_same_day")
    if any(n > 1 for n in Counter(r.event_date for r in rows).values()):
        return all_rules("review_required", "duplicate_insemination_day")
    statuses = []
    for row in rows:
        check = require_date(row.check_date, "check_date") if row.check_date is not None else None
        available = require_date(row.check_available_on, "check_available_on") if row.check_available_on is not None else check
        if (available is not None and available > as_of) or (check is not None and check > as_of):
            statuses.append("pending")
            continue
        if row.check_result not in {None, "pregnant", "open"}:
            raise ValueError("Неизвестный результат УЗИ")
        if check and check < row.event_date:
            return all_rules("review_required", "check_before_insemination")
        if row.check_result is not None and check is None:
            return all_rules("review_required", "check_result_has_no_date")
        if check is not None and check <= as_of and (available is None or available <= as_of):
            if row.check_result is None:
                return all_rules("review_required", "check_result_missing")
            statuses.append(row.check_result)
        else:
            statuses.append("pending")
    if "pregnant" in statuses[:-1]:
        return all_rules("review_required", "insemination_after_confirmed_pregnancy")
    latest, current = rows[-1], statuses[-1]
    days = (as_of - latest.event_date).days
    result = {}
    if current == "pending":
        due_from = latest.event_date + timedelta(days=policy.check_from_days)
        due_to = latest.event_date + timedelta(days=policy.check_to_days)
        details = {"insemination_date": latest.event_date.isoformat(), "days_since": days,
                   "due_from": due_from.isoformat(), "due_to": due_to.isoformat(),
                   "overdue": days > policy.check_to_days}
        result["pregnancy_check"] = signal("pregnancy_check", "attention" if days >= policy.check_from_days else "no_signal",
                                            "pregnancy_check_due" if days >= policy.check_from_days else "check_window_not_started",
                                            [latest], details)
    else:
        result["pregnancy_check"] = signal("pregnancy_check", "no_signal", "latest_check_known", [latest])
    streak = 0
    for item in reversed(statuses):
        if item != "open":
            break
        streak += 1
    result["repeat_breeders"] = signal("repeat_breeders", "attention" if streak >= policy.repeat_attempts else "no_signal",
                                        "consecutive_confirmed_open" if streak >= policy.repeat_attempts else "confirmed_open_streak_below_threshold",
                                        rows[-streak:] if streak else [latest],
                                        {"confirmed_open_streak": streak, "threshold": policy.repeat_attempts,
                                         "latest_result": current, "is_diagnosis": False})
    if current != "pregnant":
        result["expected_calving"] = signal("expected_calving", "no_signal", "latest_pregnancy_not_confirmed", [latest])
    else:
        expected = latest.event_date + timedelta(days=policy.gestation_days)
        left = (expected - as_of).days
        details = {"expected_date": expected.isoformat(), "days_remaining": left,
                   "gestation_days": policy.gestation_days, "planning_estimate": True}
        if days > policy.pregnancy_history_limit_days or left < -policy.calving_overdue_days:
            state, reason = "review_required", "pregnancy_without_recorded_calving"
        elif left <= policy.calving_horizon_days:
            state, reason = "attention", "expected_calving_in_window"
        else:
            state, reason = "no_signal", "expected_calving_outside_window"
        result["expected_calving"] = signal("expected_calving", state, reason, [latest], details)
    return result
