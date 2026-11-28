"""SHAP contributions of the conception pipeline, expressed in percentage points.

Linear model: exact interventional SHAP in log-odds, phi_j = coef_j * (z_j - E[z_j]),
with the background mean taken from the training matrix. XGBoost: built-in TreeSHAP
(``pred_contribs``). Encoded columns (one-hot levels, missing indicators, spline basis,
month sin/cos) are summed back to one source feature. The log-odds contributions are
scaled to the probability scale so that they add up exactly to score - base_score;
this keeps the sign and the relative size of each SHAP value.
"""

import math
from datetime import date

GROUPS = {"month_sin": "season", "month_cos": "season"}
GROUP_LABELS = {"season": "Сезон осеменения"}
# Planned-service inputs that a caller may not know yet. They are marginalised to the
# training average instead of being treated as the category "unknown".
PLAN_FIELDS = ("bull", "sexed", "heat_detection", "technician")
MONTHS_IN = ("январе", "феврале", "марте", "апреле", "мае", "июне", "июле", "августе",
             "сентябре", "октябре", "ноябре", "декабре")


def column_groups(names, features):
    """Map ColumnTransformer output names (``transformer__column``) to source features."""
    ordered = sorted(features, key=len, reverse=True)
    groups = []
    for name in names:
        rest = name.split("__", 1)[1] if "__" in name else name
        if rest.startswith("missingindicator_"):
            rest = rest[len("missingindicator_"):]
        match = next((f for f in ordered if rest == f or rest.startswith(f + "_")), None)
        if match is None:
            raise ValueError("Столбец модели не сопоставлен признаку: " + name)
        groups.append(GROUPS.get(match, match))
    return groups


def background(pipeline, frame):
    """Training-set mean of the encoded matrix; the SHAP reference point."""
    matrix = dense(pipeline.named_steps["preprocess"].transform(frame))
    return matrix.mean(axis=0)


def dense(matrix):
    return matrix.toarray() if hasattr(matrix, "toarray") else matrix


def _sigmoid(x):
    return 1 / (1 + math.exp(-x)) if x >= 0 else math.exp(x) / (1 + math.exp(x))


def contributions(pipeline, frame, explain, unknown=()):
    """Return per-row (base_logit, {group: phi_logit}) for an encoded frame."""
    import numpy as np
    matrix = dense(pipeline.named_steps["preprocess"].transform(frame)).astype(float)
    mean = np.asarray(explain["background"], dtype=float)
    groups = explain["columns"]
    for field in unknown:
        columns = [i for i, g in enumerate(groups) if g == field]
        matrix[:, columns] = mean[columns]
    model = pipeline.named_steps["model"]
    if explain["method"] == "linear_shap":
        coef = model.coef_[0]
        phi = (matrix - mean) * coef
        base = np.full(len(matrix), float(model.intercept_[0] + coef @ mean))
    elif explain["method"] == "tree_shap":
        import xgboost
        raw = model.get_booster().predict(xgboost.DMatrix(matrix), pred_contribs=True)
        phi, base = raw[:, :-1], raw[:, -1]
    else:
        raise ValueError("Неизвестный метод объяснения")
    order = list(dict.fromkeys(groups))
    index = {g: [i for i, c in enumerate(groups) if c == g] for g in order}
    rows = []
    for r in range(len(matrix)):
        rows.append((float(base[r]), {g: float(phi[r, cols].sum()) for g, cols in index.items()}))
    return rows


def to_pp(base_logit, phis):
    """Scale log-odds SHAP values so that they sum to (score - base) * 100 exactly."""
    total = sum(phis.values())
    p0 = _sigmoid(base_logit)
    p = _sigmoid(base_logit + total)
    # (p - p0) / total is the secant slope of the sigmoid; at total -> 0 it is p0(1-p0).
    slope = (p - p0) / total if abs(total) > 1e-9 else p0 * (1 - p0)
    return p, p0, {g: v * slope * 100 for g, v in phis.items()}


def plural(n, one, few, many):
    n = abs(int(n))
    if n % 10 == 1 and n % 100 != 11:
        return one
    if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14:
        return few
    return many


def decimal(x, digits=1):
    return f"{x:.{digits}f}".replace(".", ",")


def days(n):
    n = int(round(n))
    return f"{n} {plural(n, 'день', 'дня', 'дней')}"


def factor_text(field, values, event_date, display=None):
    """Russian explanation of one factor, using the value the model actually saw."""
    display = display or {}
    v = values.get(field)
    if field == "season":
        return "Осеменение в " + MONTHS_IN[date.fromisoformat(event_date).month - 1]
    if field == "age_days":
        return "Возраст не известен" if v is None else f"Возраст {decimal(v / 365.25)} года"
    if field == "days_since_calving":
        return "Дата отёла не записана" if v is None else f"{days(v)} после отёла"
    if field == "lactation_no":
        return "Номер лактации не известен" if v is None else f"{int(v)}-я лактация"
    if field == "previous_attempts_cycle":
        n = int(v or 0)
        return "Первое осеменение в цикле" if n == 0 else \
            f"{n} {plural(n, 'предыдущее осеменение', 'предыдущих осеменения', 'предыдущих осеменений')} в цикле"
    if field == "known_open_cycle":
        n = int(v or 0)
        return "Нет отрицательных УЗИ в цикле" if n == 0 else f"{n} {plural(n, 'отрицательное', 'отрицательных', 'отрицательных')} УЗИ в цикле"
    if field == "previous_attempts_365d":
        n = int(v or 0)
        return f"{n} {plural(n, 'осеменение', 'осеменения', 'осеменений')} за предыдущий год"
    if field == "days_since_previous_insemination":
        return "Ранее не осеменялась" if v is None else f"{days(v)} после прошлого осеменения"
    if field == "milk_kg":
        return "Нет данных об удое" if v is None else f"Удой на последней дойке {decimal(v)} кг"
    if field == "scc_log1p":
        return "Нет данных о сом. клетках" if v is None else f"Сом. клетки {round(math.expm1(v))} тыс./мл"
    if field == "fat_pct":
        return "Нет данных о жире" if v is None else f"Жир {decimal(v, 2)} %"
    if field == "protein_pct":
        return "Нет данных о белке" if v is None else f"Белок {decimal(v, 2)} %"
    if field == "days_since_milk_test":
        return "Нет контрольных доек в лактации" if v is None else f"Контрольная дойка {days(v)} назад"
    if field == "treatments_90d":
        n = int(v or 0)
        return "Не лечилась 90 дней" if n == 0 else f"{n} {plural(n, 'лечение', 'лечения', 'лечений')} за 90 дней"
    if field == "estimated_dim":
        return "Дни доения не известны" if v is None else f"{days(v)} доения"
    if field == "last_recorded_dim":
        return "Нет дней доения в дойках" if v is None else f"{days(v)} доения на последней дойке"
    if field == "milk_delta_60d":
        if v is None:
            return "Нет динамики удоя"
        return "Удой не изменился между дойками" if abs(v) < 0.05 else \
            f"Удой {'вырос' if v > 0 else 'снизился'} на {decimal(abs(v))} кг между дойками"
    if field == "scc_log_delta_60d":
        if v is None:
            return "Нет динамики сом. клеток"
        return "Сом. клетки не изменились между дойками" if abs(v) < 0.05 else \
            f"Сом. клетки {'выросли' if v > 0 else 'снизились'} между дойками"
    if field == "days_since_treatment":
        return "Лечений не записано" if v is None else f"Последнее лечение {days(v)} назад"
    if field == "milk_tests_90d":
        n = int(v or 0)
        return "Нет контрольных доек в лактации за 90 дней" if n == 0 else \
            f"{n} {plural(n, 'контрольная дойка', 'контрольные дойки', 'контрольных доек')} в лактации за 90 дней"
    if field == "historical_services_known":
        n = int(v or 0)
        return f"{n} {plural(n, 'осеменение', 'осеменения', 'осеменений')} в истории"
    if field == "breed":
        return "Порода не указана" if v in (None, "unknown") else f"Порода: {v}"
    if field == "bull":
        name = display.get("bull")
        if v in (None, "unknown"):
            return "Бык не указан"
        if str(v).startswith("unresolved:"):
            return f"Бык {name} без данных в справочнике" if name else "Бык не найден в справочнике"
        return f"Бык {name or v}"
    if field == "sexed":
        return "Сексированное семя" if v == "sexed" else "Обычное семя"
    if field == "heat_detection":
        return "Способ выявления охоты не указан" if v in (None, "unknown") else f"Охота: {v}"
    if field == "technician":
        name = display.get("technician")
        return "Техник не указан" if v in (None, "unknown") else f"Техник {name or v}"
    if field == "lactation_history":
        return {"calving_and_milk": "Есть отёл и контрольные дойки",
                "calving_only": "Есть отёл, нет контрольных доек",
                "milk_only": "Есть дойки, отёл не записан",
                "no_lactation_records": "Нет записей об отёлах и дойках"}.get(v, "Сведения о лактации")
    return field


def factors(pp, values, event_date, display=None, unknown=(), limit=3, text=None):
    text = text or factor_text
    items = [{"feature": g, "text": text(g, values, event_date, display), "delta_pp": round(d, 2)}
             for g, d in pp.items() if g not in unknown and abs(d) >= 0.05]
    items.sort(key=lambda f: abs(f["delta_pp"]), reverse=True)
    return items[:limit]


def global_importance(rows, labels):
    """Mean |SHAP| in percentage points over the training rows, per source feature."""
    totals = {}
    for base, phis in rows:
        _, _, pp = to_pp(base, phis)
        for g, d in pp.items():
            totals[g] = totals.get(g, 0.0) + abs(d)
    n = max(len(rows), 1)
    ranked = sorted(((g, t / n) for g, t in totals.items()), key=lambda x: x[1], reverse=True)
    return [{"feature": g, "label": GROUP_LABELS.get(g, labels.get(g, g)), "mean_abs_pp": round(v, 3)} for g, v in ranked]
