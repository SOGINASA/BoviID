"""Shared contracts for date-based screening signals, not clinical diagnoses."""

from dataclasses import dataclass
from datetime import date

SIGNALS_VERSION = "1.0.1"


def require_date(value, name):
    if type(value) is not date:
        raise ValueError(f"{name}: нужна календарная дата без времени")
    return value


def require_integer(value, name, minimum=1):
    if type(value) is not int or value < minimum:
        raise ValueError(f"{name}: требуется целое число не меньше {minimum}")


@dataclass(frozen=True)
class Signal:
    animal_id: str
    rule: str
    state: str
    as_of: str
    reason_codes: tuple[str, ...]
    evidence_ids: tuple[str, ...] = ()
    details: dict | None = None

    @property
    def requires_attention(self):
        return self.state in {"attention", "review_required"}


@dataclass(frozen=True)
class CalvingEvent:
    id: str
    animal_id: str
    event_date: date
    available_on: date | None = None


def visible_events(animal_id, events, as_of):
    require_date(as_of, "as_of")
    if not isinstance(animal_id, str) or not animal_id.strip():
        raise ValueError("Нужен идентификатор животного")
    rows, seen = [], set()
    for row in events:
        if row.animal_id != animal_id:
            raise ValueError("Передано событие другого животного")
        if not isinstance(row.id, str) or not row.id.strip() or row.id in seen:
            raise ValueError("Пустой или повторный идентификатор события")
        seen.add(row.id)
        day = require_date(row.event_date, "event_date")
        available = require_date(row.available_on, "available_on") if row.available_on is not None else day
        if day <= as_of and available <= as_of:
            rows.append(row)
    return sorted(rows, key=lambda r: (r.event_date, r.id))
