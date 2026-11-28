"""cull_risk_90d features from events in the API/PostgreSQL format (``animal_events``).

The same function serves training (fixtures built from the workbook) and live
predictions (snapshot sent by the Go API), so there is no second feature pipeline.
A snapshot is taken at the end of day ``t``: only events dated ``<= t`` are visible.
Disposal events, the registry status and the reason are never features.
"""

from datetime import date, timedelta
import math

FEATURES_VERSION = "1.0.0"
NUMERIC_FEATURES = (
    "age_days", "lactation_no", "dim", "pregnant", "days_not_pregnant", "services_cycle", "failed_services_cycle",
    "milk_last", "milk_trend_3", "scc_last_log", "scc_max3_log", "days_since_milk_test",
    "mastitis_12m", "hoof_12m", "metabolic_12m", "gyn_12m", "treatments_12m", "hospital_days_12m",
)
CATEGORICAL_FEATURES = ("group_kind",)
FEATURES = NUMERIC_FEATURES + CATEGORICAL_FEATURES
FEATURE_LABELS = {
    "age_days": "Возраст", "lactation_no": "Номер лактации", "dim": "Дни доения", "pregnant": "Стельность",
    "days_not_pregnant": "Дни без стельности", "services_cycle": "Осеменения в цикле",
    "failed_services_cycle": "Неудачные осеменения в цикле", "milk_last": "Удой на последней дойке",
    "milk_trend_3": "Изменение удоя за 3 дойки", "scc_last_log": "Сом. клетки на последней дойке",
    "scc_max3_log": "Максимум сом. клеток за 3 дойки", "days_since_milk_test": "Давность контрольной дойки",
    "mastitis_12m": "Маститы за 12 месяцев", "hoof_12m": "Болезни конечностей за 12 месяцев",
    "metabolic_12m": "Обменные болезни за 12 месяцев", "gyn_12m": "Гинекологические болезни за 12 месяцев",
    "treatments_12m": "Лечения за 12 месяцев", "hospital_days_12m": "Дни в госпитале за 12 месяцев",
    "group_kind": "Тип группы",
}
# Disposal kinds that count as the target; sales of bull calves and breeding stock are not culls.
CULL_KINDS = {"cull_sale", "forced_cull", "death"}
GROUP_KIND = {"Новотельные": "lactating", "Раздой": "lactating", "Дойное 1": "lactating", "Дойное 2": "lactating",
              "Сухостой": "dry", "Родильное": "maternity", "Госпиталь": "hospital", "Карантин": "quarantine",
              "Профилакторий": "hospital"}


def _day(value):
    return value if isinstance(value, date) else date.fromisoformat(value)


def _num(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value < 0:
        return None
    return float(value)


def _category(event):
    p = event["payload"]
    category = p.get("category") or ""
    diagnosis = str(p.get("diagnosis") or p.get("diagnosis_raw") or "").lower()
    if category == "mastitis" or "мастит" in diagnosis:
        return "mastitis"
    if category in {"hoof", "metabolic", "gyn"}:
        return category
    return "other"


def build_features(animal, events, t):
    """animal: {birth_date}; events: [{id, type, event_date, payload}] of this animal."""
    t = _day(t)
    birth = _day(animal["birth_date"]) if animal.get("birth_date") else None
    seen = sorted((e for e in events if _day(e["event_date"]) <= t), key=lambda e: (_day(e["event_date"]), e["id"]))
    by = {}
    for e in seen:
        by.setdefault(e["type"], []).append(e)
    calvings = by.get("calving", [])
    last_calving = _day(calvings[-1]["event_date"]) if calvings else None
    lact = max([int(c["payload"].get("lactation_no") or 0) for c in calvings] + [len(calvings)]) if calvings else 0
    cycle = [e for e in by.get("insemination", []) if last_calving is None or _day(e["event_date"]) > last_calving]
    checked = [e for e in cycle if e["payload"].get("check_date") and _day(e["payload"]["check_date"]) <= t]
    pregnant = bool(checked) and checked[-1]["payload"].get("check_result") == "pregnant"
    failed = sum(e["payload"].get("check_result") == "open" for e in checked)
    tests = [e for e in by.get("milk_test", []) if (last_calving is None or _day(e["event_date"]) > last_calving)
             and e["payload"].get("suspect") is not True]
    last3 = tests[-3:]
    milk = [_num(e["payload"].get("milk_kg")) for e in last3]
    scc = [_num(e["payload"].get("scc_k")) for e in last3]
    year_ago = t - timedelta(days=365)
    recent_tr = [e for e in by.get("treatment", []) if _day(e["event_date"]) > year_ago]
    cats = [_category(e) for e in recent_tr]
    hospital, inside = 0, None
    for e in by.get("movement", []):
        when = _day(e["event_date"])
        if inside is not None:
            hospital += max(0, (when - max(inside, year_ago)).days)
            inside = None
        if e["payload"].get("to_group") == "Госпиталь":
            inside = when
    if inside is not None:
        hospital += max(0, (t - max(inside, year_ago)).days)
    group = by.get("movement", [])[-1]["payload"].get("to_group") if by.get("movement") else None
    dim = (t - last_calving).days if last_calving else None
    values = {
        "age_days": (t - birth).days if birth else None,
        "lactation_no": float(lact),
        "dim": dim,
        "pregnant": 1.0 if pregnant else 0.0,
        "days_not_pregnant": None if dim is None else (0.0 if pregnant else float(dim)),
        "services_cycle": float(len(cycle)),
        "failed_services_cycle": float(failed),
        "milk_last": milk[-1] if milk else None,
        "milk_trend_3": milk[-1] - milk[0] if len(milk) >= 2 and None not in (milk[0], milk[-1]) else None,
        "scc_last_log": math.log1p(scc[-1]) if scc and scc[-1] is not None else None,
        "scc_max3_log": math.log1p(max(x for x in scc if x is not None)) if any(x is not None for x in scc) else None,
        "days_since_milk_test": (t - _day(tests[-1]["event_date"])).days if tests else None,
        "mastitis_12m": float(cats.count("mastitis")), "hoof_12m": float(cats.count("hoof")),
        "metabolic_12m": float(cats.count("metabolic")), "gyn_12m": float(cats.count("gyn")),
        "treatments_12m": float(len(recent_tr)), "hospital_days_12m": float(min(hospital, 365)),
        "group_kind": GROUP_KIND.get(group, "other" if group else "unknown"),
    }
    return values


def plural(n, one, few, many):
    n = abs(int(n))
    if n % 10 == 1 and n % 100 != 11:
        return one
    if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14:
        return few
    return many


def factor_text(field, values, _date=None, _display=None):
    v = values.get(field)
    d = lambda n: f"{int(n)} {plural(n, 'день', 'дня', 'дней')}"
    times = lambda n, w: f"{int(n)} {plural(n, w[0], w[1], w[2])}"
    texts = {
        "age_days": lambda: f"Возраст {str(round(v / 365.25, 1)).replace('.', ',')} года",
        "lactation_no": lambda: f"{int(v)}-я лактация",
        "dim": lambda: f"{d(v)} доения",
        "pregnant": lambda: "Стельная" if v else "Не стельная",
        "days_not_pregnant": lambda: "Стельная" if v == 0 else f"{d(v)} без стельности",
        "services_cycle": lambda: "Не осеменялась в этом цикле" if not v else f"{times(v, ('осеменение', 'осеменения', 'осеменений'))} в цикле",
        "failed_services_cycle": lambda: "Нет неудачных осеменений" if not v else f"{times(v, ('неудачное осеменение', 'неудачных осеменения', 'неудачных осеменений'))} подряд",
        "milk_last": lambda: f"Удой {str(round(v, 1)).replace('.', ',')} кг",
        "milk_trend_3": lambda: "Удой стабилен" if abs(v) < 0.5 else f"Удой {'вырос' if v > 0 else 'снизился'} на {str(round(abs(v), 1)).replace('.', ',')} кг за 3 дойки",
        "scc_last_log": lambda: f"Сом. клетки {round(math.expm1(v))} тыс./мл",
        "scc_max3_log": lambda: f"Сом. клетки до {round(math.expm1(v))} тыс./мл за 3 дойки",
        "days_since_milk_test": lambda: f"Контрольная дойка {d(v)} назад",
        "mastitis_12m": lambda: "Маститов за год не было" if not v else f"{times(v, ('мастит', 'мастита', 'маститов'))} за 12 месяцев",
        "hoof_12m": lambda: "Болезней конечностей за год не было" if not v else f"{times(v, ('случай', 'случая', 'случаев'))} болезней конечностей за 12 месяцев",
        "metabolic_12m": lambda: "Обменных болезней за год не было" if not v else f"{times(v, ('случай', 'случая', 'случаев'))} кетоза или пареза за 12 месяцев",
        "gyn_12m": lambda: "Гинекологических болезней за год не было" if not v else f"{times(v, ('гинекологическое лечение', 'гинекологических лечения', 'гинекологических лечений'))} за 12 месяцев",
        "treatments_12m": lambda: "Не лечилась 12 месяцев" if not v else f"{times(v, ('лечение', 'лечения', 'лечений'))} за 12 месяцев",
        "hospital_days_12m": lambda: "Не была в госпитале за год" if not v else f"{d(v)} в госпитале за 12 месяцев",
        "group_kind": lambda: {"lactating": "Дойная группа", "dry": "Сухостой", "maternity": "Родильное",
                               "hospital": "Сейчас в госпитале", "quarantine": "Карантин"}.get(v, "Группа не указана"),
    }
    if v is None:
        return {"dim": "Дата отёла не записана", "days_not_pregnant": "Дата отёла не записана",
                "milk_last": "Нет данных об удое", "milk_trend_3": "Нет динамики удоя",
                "scc_last_log": "Нет данных о сом. клетках", "scc_max3_log": "Нет данных о сом. клетках",
                "days_since_milk_test": "Нет контрольных доек в лактации", "age_days": "Возраст не известен"}.get(field, FEATURE_LABELS.get(field, field))
    return texts[field]() if field in texts else FEATURE_LABELS.get(field, field)
