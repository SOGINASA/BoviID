"""Features known strictly before a planned service; no current-cycle outcome fields."""

from dataclasses import dataclass
from datetime import date
import math

from ..importer.normalize import key

FEATURES_VERSION = "1.0.0"
NUMERIC_FEATURES = (
    "age_days", "days_since_calving", "lactation_no", "previous_attempts_cycle",
    "known_open_cycle", "previous_attempts_365d", "days_since_previous_insemination",
    "milk_kg", "scc_log1p", "fat_pct", "protein_pct", "days_since_milk_test",
    "treatments_90d", "month_sin", "month_cos",
)
CATEGORICAL_FEATURES = ("breed", "bull", "sexed", "heat_detection", "technician")
FEATURES = NUMERIC_FEATURES + CATEGORICAL_FEATURES
FEATURE_LABELS = {
    "age_days": "Возраст", "days_since_calving": "Дни после последнего отёла",
    "lactation_no": "Номер последней известной лактации", "previous_attempts_cycle": "Предыдущие осеменения в цикле",
    "known_open_cycle": "Известные отрицательные УЗИ в цикле", "previous_attempts_365d": "Осеменения за предыдущий год",
    "days_since_previous_insemination": "Дни после предыдущего осеменения",
    "milk_kg": "Последний известный удой", "scc_log1p": "Последний известный SCC",
    "fat_pct": "Жирность последней дойки", "protein_pct": "Белок последней дойки",
    "days_since_milk_test": "Давность контрольной дойки", "treatments_90d": "Лечения за предыдущие 90 дней",
    "month_sin": "Сезон осеменения", "month_cos": "Сезон осеменения",
    "breed": "Порода", "bull": "Выбранный бык", "sexed": "Тип семени",
    "heat_detection": "Способ выявления охоты", "technician": "Указанный техник",
}


@dataclass(frozen=True)
class HistoryEvent:
    id: str
    animal_id: str
    kind: str
    day: date
    data: dict


def optional_number(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value < 0:
        return None
    return float(value)


def category(value):
    return key(value) or "unknown"


def build_conception_features(animal, plan, history):
    """Calendar dates are availability proxies: same-day history is never used.

    animal supplies immutable birth/arrival/breed only; its current group, status,
    identifiers and note are deliberately not read. plan contains pre-service inputs.
    """
    day = date.fromisoformat(plan["event_date"])
    subject = plan["animal_id"]
    birth = date.fromisoformat(animal["birth_date"]) if animal.get("birth_date") else None
    arrival = date.fromisoformat(animal["arrival_date"]) if animal.get("arrival_date") else None
    if (birth and birth >= day) or (arrival and arrival > day):
        raise ValueError("Событие раньше рождения или поступления животного")
    if any(row.animal_id != subject for row in history):
        raise ValueError("История другого животного")
    visible = sorted((row for row in history if row.day < day), key=lambda row: (row.day, row.id))
    calvings = [row for row in visible if row.kind == "calving"]
    last_calving = calvings[-1] if calvings else None
    boundary = last_calving.day if last_calving else None
    prior = [row for row in visible if row.kind == "insemination"]
    cycle = [row for row in prior if boundary is None or row.day > boundary]
    milk = [row for row in visible if row.kind == "milk_test" and (boundary is None or row.day > boundary)]
    latest_test = milk[-1] if milk else None
    # A missing/latest suspect measurement stays missing; do not search backward for a nicer value.
    test = latest_test.data if latest_test else {}
    if test.get("suspect") is True or (latest_test and sum(row.day == latest_test.day for row in milk) > 1):
        test = {}
    known_open = []
    for row in cycle:
        checked = date.fromisoformat(row.data["check_date"]) if row.data.get("check_date") else None
        if checked and row.day <= checked < day and row.data.get("check_result") == "open":
            known_open.append(row)
    treatments = [row for row in visible if row.kind == "treatment" and (day - row.day).days <= 90]
    scc = optional_number(test.get("scc_k"))
    sexed = plan.get("sexed")
    values = {
        "age_days": (day - birth).days if birth else None,
        "days_since_calving": (day - boundary).days if boundary else None,
        "lactation_no": optional_number(last_calving.data.get("lactation_no")) if last_calving and sum(row.day == boundary for row in calvings) == 1 else None,
        "previous_attempts_cycle": len(cycle), "known_open_cycle": len(known_open),
        "previous_attempts_365d": sum((day - row.day).days <= 365 for row in prior),
        "days_since_previous_insemination": (day - prior[-1].day).days if prior else None,
        "milk_kg": optional_number(test.get("milk_kg")), "scc_log1p": math.log1p(scc) if scc is not None else None,
        "fat_pct": optional_number(test.get("fat_pct")), "protein_pct": optional_number(test.get("protein_pct")),
        "days_since_milk_test": (day - latest_test.day).days if latest_test else None,
        "treatments_90d": len(treatments),
        "month_sin": math.sin(2 * math.pi * (day.month - 1) / 12),
        "month_cos": math.cos(2 * math.pi * (day.month - 1) / 12),
        "breed": category(animal.get("breed")), "bull": category(plan.get("bull_raw")),
        "sexed": "sexed" if sexed is True else "conventional" if sexed is False else "unknown",
        "heat_detection": category(plan.get("heat_detection_raw")), "technician": category(plan.get("technician")),
    }
    used = {row.id: {"id": row.id, "event_date": row.day.isoformat(), "available_on": row.day.isoformat()}
            for row in [*prior, *calvings, *treatments, *([latest_test] if latest_test else [])]}
    for row in known_open:
        # The event existed earlier but its result only became usable on the check date.
        used[row.id]["available_on"] = row.data["check_date"]
    return values, list(used.values())
