"""Additional pre-service history and deterministic catalogue aliases, without outcomes."""

from datetime import date
import math
import unicodedata

from .build import (CATEGORICAL_FEATURES as V1_CATEGORIES, NUMERIC_FEATURES as V1_NUMERIC,
                    FEATURE_LABELS as V1_LABELS, build_conception_features, optional_number)

FEATURES_VERSION = "2.0.0"
NUMERIC_FEATURES = V1_NUMERIC + (
    "estimated_dim", "last_recorded_dim", "milk_delta_60d", "scc_log_delta_60d",
    "days_since_treatment", "milk_tests_90d", "historical_services_known",
)
CATEGORICAL_FEATURES = V1_CATEGORIES + ("lactation_history",)
FEATURES = NUMERIC_FEATURES + CATEGORICAL_FEATURES
FEATURE_LABELS = {**V1_LABELS,
    "estimated_dim": "Дни доения по предыдущему измерению",
    "last_recorded_dim": "DIM последней известной контрольной дойки",
    "milk_delta_60d": "Изменение удоя по двум прошлым измерениям",
    "scc_log_delta_60d": "Изменение SCC по двум прошлым измерениям",
    "days_since_treatment": "Давность последнего записанного лечения",
    "milk_tests_90d": "Число контрольных доек за предыдущие 90 дней",
    "historical_services_known": "Объём известной истории осеменений",
    "lactation_history": "Доступные сведения о лактации",
}


def reference_key(value):
    return "".join(c for c in unicodedata.normalize("NFKC", str(value or "")).casefold().replace("ё", "е") if c.isalnum())


def bull_aliases(records):
    candidates = {}
    for record in records:
        if record["status"] != "ready":
            continue
        data = record["data"]
        code = unicodedata.normalize("NFKC", str(data.get("code") or "")).strip().upper()
        code_key, name = reference_key(code), reference_key(data.get("name"))
        if not code:
            continue
        for alias in {code_key, name, name + code_key, code_key + name} - {""}:
            candidates.setdefault(alias, set()).add(code)
    # Ambiguous names must not silently select a bull.
    return {alias: next(iter(codes)) for alias, codes in candidates.items() if len(codes) == 1}


def build_features(animal, plan, history, aliases=None):
    values, evidence = build_conception_features(animal, plan, history)
    day = date.fromisoformat(plan["event_date"])
    visible = sorted((r for r in history if r.day < day), key=lambda r: (r.day, r.id))
    calvings = [r for r in visible if r.kind == "calving"]
    boundary = calvings[-1].day if calvings else None
    milk = [r for r in visible if r.kind == "milk_test" and (boundary is None or r.day > boundary)]
    latest = milk[-1] if milk else None
    unique_latest = latest and sum(r.day == latest.day for r in milk) == 1 and latest.data.get("suspect") is not True
    dim = optional_number(latest.data.get("days_in_milk")) if unique_latest else None
    previous = milk[-2] if len(milk) >= 2 else None
    pair_valid = (unique_latest and previous and previous.day < latest.day
                  and (latest.day - previous.day).days <= 60 and previous.data.get("suspect") is not True
                  and sum(r.day == previous.day for r in milk) == 1)
    if pair_valid:
        previous_dim = optional_number(previous.data.get("days_in_milk"))
        if previous_dim is not None and dim is not None and dim <= previous_dim:
            pair_valid = False
    # Trends are missing if the latest two observations are incomplete; never skip
    # over a missing measurement to obtain a more favourable/complete pair.
    milk_delta, scc_delta = None, None
    if pair_valid:
        before, after = optional_number(previous.data.get("milk_kg")), optional_number(latest.data.get("milk_kg"))
        if before is not None and after is not None:
            milk_delta = after - before
        before, after = optional_number(previous.data.get("scc_k")), optional_number(latest.data.get("scc_k"))
        if before is not None and after is not None:
            scc_delta = math.log1p(after) - math.log1p(before)
    treatments = [r for r in visible if r.kind == "treatment"]
    values.update({
        "estimated_dim": dim + (day - latest.day).days if dim is not None else values["days_since_calving"],
        "last_recorded_dim": dim,
        "milk_delta_60d": milk_delta, "scc_log_delta_60d": scc_delta,
        "days_since_treatment": (day - treatments[-1].day).days if treatments else None,
        "milk_tests_90d": sum((day - r.day).days <= 90 for r in milk),
        "historical_services_known": sum(r.kind == "insemination" for r in visible),
        "lactation_history": "calving_and_milk" if calvings and milk else "calving_only" if calvings else "milk_only" if milk else "no_lactation_records",
    })
    key = reference_key(plan.get("bull_raw"))
    values["bull"] = (aliases or {}).get(key, "unresolved:" + key if key else "unknown")
    values["technician"] = reference_key(plan.get("technician")) or "unknown"
    used = {row["id"]: row for row in evidence}
    for row in [*([previous] if pair_valid else []), *([treatments[-1]] if treatments else [])]:
        used.setdefault(row.id, {"id": row.id, "event_date": row.day.isoformat(), "available_on": row.day.isoformat()})
    return values, list(used.values())
