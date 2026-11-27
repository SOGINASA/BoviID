"""Pure shift-list calculation. Acknowledgement never removes a milk restriction."""

from dataclasses import dataclass
from datetime import datetime
from uuid import NAMESPACE_URL, uuid5

from .milk import iso, require_id, require_time


@dataclass(frozen=True)
class Acknowledgement:
    animal_id: str
    shift_id: str
    task_id: str
    staff_id: str
    seen_at: datetime


def build_shift_list(decisions, shift_id, as_of, acknowledgements=()):
    require_id(shift_id, "shift_id")
    as_of = require_time(as_of, "as_of")
    acks = {}
    for ack in acknowledgements:
        require_id(ack.staff_id, "staff_id")
        seen = require_time(ack.seen_at, "seen_at")
        if ack.shift_id == shift_id and seen <= as_of:
            lookup = (ack.animal_id, ack.task_id)
            if lookup not in acks or seen > acks[lookup][0]:
                acks[lookup] = seen, ack.staff_id
    tasks, seen_animals = [], set()
    for decision in decisions:
        if decision.animal_id in seen_animals:
            raise ValueError("Несколько решений для одного животного в списке смены")
        seen_animals.add(decision.animal_id)
        if require_time(datetime.fromisoformat(decision.evaluated_at), "evaluated_at") != as_of:
            raise ValueError("Решение нужно пересчитать на время формирования списка смены")
        if decision.state not in {"withhold", "review_required"}:
            continue
        task_id = str(uuid5(NAMESPACE_URL, f"boviid:shift:{shift_id}:{decision.animal_id}:"
                           f"{decision.evidence_token}:{decision.state}:{decision.reason_codes}"))
        ack = acks.get((decision.animal_id, task_id))
        tasks.append({
            "id": task_id,
            "animal_id": decision.animal_id, "shift_id": shift_id, "state": decision.state,
            "title": "Молоко не сдавать" if decision.state == "withhold" else "Проверить ограничение по молоку",
            "requires_separate_milk": decision.requires_separate_milk,
            "earliest_review_at": decision.earliest_review_at, "evidence_token": decision.evidence_token,
            "treatment_ids": list(decision.treatment_ids), "reason_codes": list(decision.reason_codes),
            "acknowledged": ack is not None, "acknowledged_by": ack[1] if ack else None,
            "acknowledged_at": iso(ack[0]) if ack else None,
        })
    return sorted(tasks, key=lambda t: (0 if t["state"] == "withhold" else 1, t["animal_id"]))
