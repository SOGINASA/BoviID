"""Attention for consecutive elevated individual-cow SCC measurements."""

from dataclasses import dataclass
from datetime import date
import math

from .signals import Signal, require_integer, visible_events


@dataclass(frozen=True)
class SccPolicy:
    threshold_k: float = 200
    consecutive: int = 2
    max_age_days: int = 45
    max_gap_days: int = 45

    def validate(self):
        if (isinstance(self.threshold_k, bool) or not isinstance(self.threshold_k, (int, float))
                or not math.isfinite(self.threshold_k) or self.threshold_k <= 0):
            raise ValueError("Порог SCC должен быть положительным конечным числом в тыс./мл")
        require_integer(self.consecutive, "consecutive", 2)
        require_integer(self.max_age_days, "max_age_days", 0)
        require_integer(self.max_gap_days, "max_gap_days")


@dataclass(frozen=True)
class MilkObservation:
    id: str
    animal_id: str
    event_date: date
    scc_k: float | None
    days_in_milk: int | None = None
    available_on: date | None = None


def evaluate_scc(animal_id, observations, as_of, policy=None, calvings=()):
    policy = policy or SccPolicy()
    policy.validate()
    rows = visible_events(animal_id, observations, as_of)
    births = visible_events(animal_id, calvings, as_of)
    boundary = births[-1].event_date if births else None
    if boundary:
        rows = [r for r in rows if r.event_date >= boundary]

    def result(state, reason, evidence=(), details=None):
        return Signal(animal_id, "high_scc", state, as_of.isoformat(), (reason,),
                      tuple(r.id for r in evidence), details)

    if not rows:
        return result("insufficient_data", "no_milk_tests_in_current_cycle")
    tail = rows[-policy.consecutive:]
    details = {"scc_k": [r.scc_k for r in tail], "dates": [r.event_date.isoformat() for r in tail],
               "threshold_k": policy.threshold_k, "unit": "thousand_cells_per_ml", "is_diagnosis": False,
               "cycle_start_calving_id": births[-1].id if births else None, "persistent_pattern_confirmed": False}
    if (as_of - rows[-1].event_date).days > policy.max_age_days:
        return result("insufficient_data", "latest_milk_test_stale", tail, details)
    if len({r.event_date for r in tail}) != len(tail):
        return result("review_required", "duplicate_milk_test_day", tail, details)
    if boundary and any(r.event_date == boundary for r in tail):
        return result("review_required", "calving_and_test_same_day", tail, details)
    for row in tail:
        if row.scc_k is not None and (isinstance(row.scc_k, bool) or not isinstance(row.scc_k, (int, float))
                                      or not math.isfinite(row.scc_k) or row.scc_k < 0):
            raise ValueError("SCC должен быть конечным неотрицательным числом в тыс./мл")
        if row.days_in_milk is not None:
            require_integer(row.days_in_milk, "days_in_milk", 0)

    def incomplete(reason):
        # A single current elevated measurement deserves follow-up even when a
        # persistent pattern cannot be established. Never fill the missing test.
        if tail[-1].scc_k is not None and tail[-1].scc_k > policy.threshold_k:
            return Signal(animal_id, "high_scc", "attention", as_of.isoformat(),
                          ("single_elevated_scc_recheck", reason), tuple(r.id for r in tail), details)
        return result("insufficient_data", reason, tail, details)

    if any(row.scc_k is None for row in tail):
        return incomplete("missing_scc_breaks_sequence")
    if len(tail) < policy.consecutive:
        return incomplete("too_few_consecutive_tests")
    for previous, current in zip(tail, tail[1:]):
        if (current.event_date - previous.event_date).days > policy.max_gap_days:
            return incomplete("gap_between_tests_too_large")
        if previous.days_in_milk is None or current.days_in_milk is None:
            if boundary is None:
                return incomplete("lactation_boundary_unknown")
        elif current.days_in_milk <= previous.days_in_milk:
            return incomplete("lactation_counter_reset")
    if all(r.scc_k > policy.threshold_k for r in tail):
        details["persistent_pattern_confirmed"] = True
        details["rising"] = all(a.scc_k < b.scc_k for a, b in zip(tail, tail[1:]))
        return result("attention", "consecutive_elevated_scc", tail, details)
    if tail[-1].scc_k > policy.threshold_k:
        details["rising"] = tail[-1].scc_k > tail[-2].scc_k
        return result("attention", "new_scc_elevation", tail, details)
    return result("no_signal", "consecutive_elevated_pattern_not_found", tail, details)
