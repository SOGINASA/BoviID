"""Build dev fixtures for the web mock API from the customer's Excel file.

Reads data/*.xlsx, applies the cleaning / matching rules from the spec
(tab "Данные и импорт") and writes web/mock/.data/db.json (git-ignored:
it contains customer data). This is a dev-only stand-in for the real
importer (ml/boviid_ml/importer) and the Go API derived tables.

Usage:  python3 web/mock/build_fixtures.py [path/to/file.xlsx]
"""

from __future__ import annotations

import bisect
import collections
import datetime as dt
import glob
import hashlib
import json
import math
import os
import re
import sys
from typing import Any

import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".data")

CONFIG = {
    "preg_check_from_days": 30,
    "preg_check_to_days": 40,
    "gestation_days": 280,
    "calving_horizon_days": 30,
    "dry_off_days": 60,
    "dry_off_lead_days": 10,
    "repeat_breeder_attempts": 3,
    "scc_threshold_k": 200,
    "scc_consecutive": 2,
    "no_vet_events_age_months": 6,
    "overdue_test_months": 12,
    "lactation_no_tests_days": 60,
}

# ---------------------------------------------------------------- normalize


def norm_key(s: Any) -> str:
    s = str(s).strip().lower().replace("ё", "е")
    s = s.replace("–", "-").replace("—", "-")
    return re.sub(r"[\s.]+", "", s)


INZH_RE = re.compile(r"^KZT\d{9}$")


def normalize_inzh(v: Any) -> tuple[str | None, bool]:
    """Return (normalized value or None, changed?)."""
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return None, False
    raw = str(v)
    s = re.sub(r"\s+", "", raw).upper()
    if s.startswith("T"):
        s = "KZ" + s
    if not INZH_RE.match(s):
        return None, False
    return s, s != raw


def parse_date(v: Any) -> dt.date | None:
    if v is None or v == "":
        return None
    if isinstance(v, dt.datetime):
        return v.date()
    if isinstance(v, dt.date):
        return v
    if isinstance(v, (int, float)):
        if isinstance(v, float) and math.isnan(v):
            return None
        return dt.date(1899, 12, 30) + dt.timedelta(days=int(v))
    s = str(v).strip()
    for fmt in ("%d.%m.%Y", "%d.%m.%y", "%d/%m/%Y", "%Y-%m-%d", "%d/%m/%y"):
        try:
            return dt.datetime.strptime(s, fmt).date()
        except ValueError:
            continue
    return None


def parse_num(v: Any) -> float | None:
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return None if isinstance(v, float) and math.isnan(v) else float(v)
    s = str(v).strip().replace(",", ".")
    if s in ("", "-"):
        return None
    try:
        return float(s)
    except ValueError:
        return None


def parse_inv(v: Any) -> int | None:
    n = parse_num(v)
    return int(n) if n is not None else None


BREEDS = {
    "голштинская": "Голштинская", "голшт": "Голштинская",
    "голштино-фризская": "Голштино-фризская",
    "черно-пестрая": "Чёрно-пёстрая", "ч/п": "Чёрно-пёстрая", "черно-пестр": "Чёрно-пёстрая",
    "ангусxголшт": "Помесь ангус × голштинская", "помесь(ангус)": "Помесь ангус × голштинская",
    "помесь": "Помесь",
}

GROUPS = [
    # name, kind, sort
    ("Профилакторий", "calves"), ("Телята до 3 мес", "calves"),
    ("Тёлки 3–6 мес", "heifers"), ("Тёлки 6–12 мес", "heifers"),
    ("Тёлки случного возраста", "heifers"), ("Нетели", "heifers"),
    ("Родильное", "maternity"), ("Новотельные", "lactating"), ("Раздой", "lactating"),
    ("Дойное 1", "lactating"), ("Дойное 2", "lactating"), ("Сухостой", "dry"),
    ("Госпиталь", "hospital"), ("Карантин", "quarantine"),
]
GROUP_KIND = {g: k for g, k in GROUPS}
GROUP_ALIASES = {norm_key(g): g for g, _ in GROUPS}
GROUP_ALIASES.update({
    norm_key("Телки 3-6 мес"): "Тёлки 3–6 мес",
    norm_key("Телки 6-12 мес"): "Тёлки 6–12 мес",
    norm_key("Тёлки 6-12 мес."): "Тёлки 6–12 мес",
    norm_key("Телки случного возраста"): "Тёлки случного возраста",
    norm_key("Дойная гр. 1"): "Дойное 1", norm_key("дойн.1"): "Дойное 1",
    norm_key("Дойная гр. 2"): "Дойное 2",
    norm_key("Сухостойные"): "Сухостой",
})

STATUS = {
    "встаде": "in_herd", "продан": "sold", "продана": "sold", "выбыл": "disposed",
    "выбыла": "disposed", "выбракована": "culled", "погибла": "died",
}
DISPOSAL_KIND = {
    "продажа": "sale", "продажанаплемя": "breeding_sale", "выбраковка(продажа)": "cull_sale",
    "вынужденнаявыбраковка": "forced_cull", "гибель": "death",
}
DISPOSAL_STATUS = {"sale": "sold", "breeding_sale": "sold", "cull_sale": "culled",
                   "forced_cull": "culled", "death": "died"}
CALVING_EASE = {"легкий": "easy", "спомощью": "assisted", "тяжелый": "difficult"}
SEX = {"т": "female", "телочка": "female", "телка": "female", "б": "male", "бычок": "male"}
RESULT = {"отр": "negative", "отрицательно": "negative", "-": "negative", "пол": "positive",
          "положительно": "positive"}

DIAGNOSES = [
    ("Мастит клинический", "mastitis", ["мастит", "масткл", "мастит клинический"]),
    ("Задержание последа", "gyn", ["задержание последа"]),
    ("Эндометрит", "gyn", ["эндометрит", "эндометрит острый", "послеродовой эндометрит"]),
    ("Прерывание стельности", "gyn", ["прерывание стельности"]),
    ("Кетоз", "metabolic", ["кетоз", "кетоз субклин"]),
    ("Гипокальциемия", "metabolic", ["гипокальциемия"]),
    ("Родильный парез", "metabolic", ["родильный парез"]),
    ("Пододерматит", "hoof", ["пододерматит"]), ("Ламинит", "hoof", ["ламинит"]),
    ("Болезнь Мортелларо", "hoof", ["болезнь мортелларо"]),
    ("Язва подошвы", "hoof", ["язва подошвы"]), ("Хромота", "hoof", ["хромота"]),
]
DIAG_ALIAS = {norm_key(a): (n, c) for n, c, al in DIAGNOSES for a in al + [n]}

PROCEDURES = {
    "Туберкулинизация": ("tb", "test"), "Исследование на бруцеллёз": ("brucellosis", "test"),
    "Исследование на лейкоз": ("leukosis", "test"),
    "Вакцинация против ящура": ("fmd", "vaccination"),
    "Вакцинация против сибирской язвы": ("anthrax", "vaccination"),
    "Вакцинация против ИРТ, ВД, ПГ-3": ("ibr", "vaccination"),
}

BULL_CODE_RE = re.compile(r"(\d{3}HO\d{5}|KZ-[A-Z]{2}-\d{4})")

RU_MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август",
             "сентябрь", "октябрь", "ноябрь", "декабрь"]

# ---------------------------------------------------------------- helpers


def iso(d: dt.date | None) -> str | None:
    return d.isoformat() if d else None


def jsonable(v: Any) -> Any:
    if isinstance(v, (dt.datetime, dt.date)):
        return v.strftime("%d.%m.%Y")
    if isinstance(v, float):
        return int(v) if v.is_integer() else v
    return v


class Report:
    def __init__(self) -> None:
        self.sheets: dict[str, dict[str, Any]] = {}
        self.issues: list[dict[str, Any]] = []
        self.fixes: dict[str, dict[str, Any]] = {}

    def sheet(self, name: str, rows: int) -> None:
        self.sheets[name] = {"sheet": name, "rows": rows, "accepted": 0, "fixed": 0,
                             "review": 0, "rejected": 0}

    def fix(self, sheet: str, rule: str, title: str, before: Any, after: Any) -> None:
        f = self.fixes.setdefault(f"{sheet}|{rule}", {"sheet": sheet, "rule": rule,
                                                      "title": title, "count": 0, "examples": []})
        f["count"] += 1
        if len(f["examples"]) < 3 and [str(before), str(after)] not in f["examples"]:
            f["examples"].append([str(before), str(after)])

    def issue(self, sheet: str, row: int, code: str, severity: str, message: str,
              raw: dict, candidates: list | None = None, animal_id: str | None = None) -> None:
        self.issues.append({
            "id": f"iss-{len(self.issues) + 1}", "sheet": sheet, "row": row, "code": code,
            "severity": severity, "message": message, "raw": raw,
            "candidates": candidates or [], "animal_id": animal_id, "status": "open",
        })


# ---------------------------------------------------------------- build


def read_sheets(path: str) -> dict[str, tuple[list[str], list[tuple[int, dict]]]]:
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    out = {}
    for ws in wb.worksheets:
        rows = ws.iter_rows(values_only=True)
        header = [str(h).strip() if h is not None else "" for h in next(rows)]
        data = []
        for i, r in enumerate(rows, start=2):
            if all(v is None for v in r):
                continue
            data.append((i, {h: v for h, v in zip(header, r) if h}))
        out[norm_key(ws.title)] = (ws.title, header, data)
    return out


def col(row: dict, *names: str) -> Any:
    keys = {norm_key(k): k for k in row}
    for n in names:
        k = keys.get(norm_key(n))
        if k is not None:
            return row[k]
    return None


def build(path: str) -> dict:
    sheets = read_sheets(path)
    rep = Report()

    def sheet(name: str):
        title, header, data = sheets[norm_key(name)]
        rep.sheet(title, len(data))
        return title, header, data

    def raw_of(header: list[str], row: dict) -> dict:
        return {h: jsonable(row.get(h)) for h in header if h}

    # --- bulls
    t_bulls, h_bulls, bull_rows = sheet("Быки")
    bulls, bull_by_code, bull_by_name = [], {}, {}
    for rn, r in bull_rows:
        code = str(col(r, "Код")).strip()
        b = {"id": code, "code": code, "name": str(col(r, "Кличка")).strip(),
             "breed": str(col(r, "Порода") or ""), "supplier": col(r, "Поставщик"),
             "country": col(r, "Страна")}
        bulls.append(b)
        bull_by_code[code] = b
        bull_by_name[b["name"].casefold()] = b
        rep.sheets[t_bulls]["accepted"] += 1

    def parse_bull(v: Any) -> tuple[str | None, bool]:
        if v is None:
            return None, False
        s = str(v).strip()
        m = BULL_CODE_RE.search(s.upper())
        if m and m.group(1) in bull_by_code:
            return m.group(1), s != m.group(1)
        name = re.sub(r"\(.*?\)", "", s).strip().casefold()
        b = bull_by_name.get(name)
        return (b["code"], True) if b else (None, False)

    # --- registry
    t_reg, h_reg, reg_rows = sheet("Реестр")
    animals: dict[str, dict] = {}
    inzh_index: dict[str, list[str]] = collections.defaultdict(list)
    inv_index: dict[int, list[str]] = collections.defaultdict(list)
    for rn, r in reg_rows:
        aid = f"a{rn - 1:05d}"
        fixed = False
        inv = parse_inv(col(r, "Инв. №"))
        inzh_raw = col(r, "ИНЖ")
        inzh, ch = normalize_inzh(inzh_raw)
        if ch:
            fixed = True
            rep.fix(t_reg, "inzh", "ИНЖ приведён к формату KZT + 9 цифр", inzh_raw, inzh)
        breed_raw = col(r, "Порода")
        breed = BREEDS.get(norm_key(breed_raw)) if breed_raw else None
        if breed and breed != breed_raw:
            fixed = True
            rep.fix(t_reg, "breed", "Порода сведена к справочнику", breed_raw, breed)
        grp_raw = col(r, "Группа")
        grp = GROUP_ALIASES.get(norm_key(grp_raw)) if grp_raw else None
        if grp and grp != grp_raw:
            fixed = True
            rep.fix(t_reg, "group", "Группа сведена к справочнику", grp_raw, grp)
        origin_raw = str(col(r, "Происхождение") or "")
        origin = "own" if origin_raw.startswith("собств") else (
            "import" if origin_raw.startswith("импорт") else "purchase")
        country = origin_raw.split(",", 1)[1].strip() if "," in origin_raw else None
        birth = parse_date(col(r, "Дата рождения"))
        arrival_raw = col(r, "Дата поступления")
        arrival = parse_date(arrival_raw)
        if isinstance(arrival_raw, str) and arrival:
            fixed = True
            rep.fix(t_reg, "date", "Дата из текста приведена к дате", arrival_raw, arrival.strftime("%d.%m.%Y"))
        sire_raw = col(r, "Отец")
        sire, sire_fixed = parse_bull(sire_raw)
        if sire_fixed:
            fixed = True
            rep.fix(t_reg, "bull", "Бык найден по коду или кличке", sire_raw, sire)
        status_raw = col(r, "Статус")
        note = col(r, "Примечание")
        a = {
            "id": aid, "inv": inv, "inzh": inzh, "inzh_raw": None if inzh_raw is None else str(inzh_raw),
            "name": col(r, "Кличка"), "sex": "female" if str(col(r, "Пол")).startswith("т") else "male",
            "breed": breed or breed_raw, "birth_date": iso(birth), "origin": origin,
            "origin_country": country, "foreign_id": col(r, "Номер страны происхождения"),
            "arrival_date": iso(arrival), "dam_raw": jsonable(col(r, "Мать")), "dam_id": None,
            "sire_bull_id": sire, "sire_raw": sire_raw, "status": "in_herd",
            "registry_status": STATUS.get(norm_key(status_raw), "in_herd"),
            "registry_group": grp, "current_group": grp, "created_from": "registry",
            "note": note, "source": {"sheet": t_reg, "row": rn}, "raw": raw_of(h_reg, r),
        }
        animals[aid] = a
        if inzh:
            inzh_index[inzh].append(aid)
        if inv is not None:
            inv_index[inv].append(aid)
        if not inzh:
            rep.issue(t_reg, rn, "inzh_missing" if inzh_raw is None else "inzh_invalid", "warning",
                      f"У животного инв. № {inv} нет ИНЖ" if inzh_raw is None
                      else f"ИНЖ «{inzh_raw}» не прошёл проверку формата", a["raw"], animal_id=aid)
            rep.sheets[t_reg]["review"] += 1
        elif fixed:
            rep.sheets[t_reg]["fixed"] += 1
        else:
            rep.sheets[t_reg]["accepted"] += 1

    for inzh, ids in inzh_index.items():
        if len(ids) > 1:
            for aid in ids:
                a = animals[aid]
                rep.issue(t_reg, a["source"]["row"], "inzh_duplicate", "error",
                          f"ИНЖ {inzh} записан у {len(ids)} животных"
                          + (f" (примечание «{a['note']}»)" if a["note"] else ""),
                          a["raw"], candidates=[{"animal_id": o} for o in ids if o != aid], animal_id=aid)

    # --- disposals (end of inventory interval)
    t_dis, h_dis, dis_rows = sheet("Выбытие")
    disposals: list[dict] = []
    deferred_disposals = []
    for rn, r in dis_rows:
        d = parse_date(col(r, "Дата"))
        inzh_raw = col(r, "ИНЖ")
        inzh, ch = normalize_inzh(inzh_raw)
        if ch:
            rep.fix(t_dis, "inzh", "ИНЖ приведён к формату KZT + 9 цифр", inzh_raw, inzh)
        kind = DISPOSAL_KIND.get(norm_key(col(r, "Вид выбытия")), "sale")
        ev = {"id": f"dis-{rn}", "type": "disposal", "date": iso(d), "kind": kind,
              "reason": col(r, "Причина"), "live_weight_kg": parse_num(col(r, "Живой вес, кг")),
              "act_no": col(r, "Акт №"), "inv": parse_inv(col(r, "Инв. №")),
              "source": {"sheet": t_dis, "row": rn}, "raw": raw_of(h_dis, r),
              "match": "normalized" if ch else "exact", "_fixed": ch or isinstance(col(r, "Дата"), str)}
        ids = inzh_index.get(inzh or "", [])
        if len(ids) == 1:
            ev["animal_id"] = ids[0]
            disposals.append(ev)
        else:
            deferred_disposals.append((ev, inzh))

    for ev in disposals:
        a = animals[ev["animal_id"]]
        a["status"] = DISPOSAL_STATUS[ev["kind"]]
        a["disposal_date"] = ev["date"]

    # inventory intervals
    def interval(a: dict) -> tuple[str, str]:
        start = a.get("birth_date") or a.get("arrival_date") or "1900-01-01"
        if a.get("arrival_date") and a["origin"] != "own":
            start = min(start, a["arrival_date"])
        return start, a.get("disposal_date") or "9999-12-31"

    def resolve_inv(inv: int | None, d: dt.date | None) -> tuple[str | None, list[str]]:
        if inv is None:
            return None, []
        ids = inv_index.get(inv, [])
        if not ids:
            return None, []
        if d is None or len(ids) == 1:
            return (ids[0], ids) if len(ids) == 1 else (None, ids)
        ds = d.isoformat()
        hits = [i for i in ids if interval(animals[i])[0] <= ds <= interval(animals[i])[1]]
        if len(hits) == 1:
            return hits[0], ids
        return None, ids

    # --- calvings
    t_calv, h_calv, calv_rows = sheet("Отёлы")
    calvings = []
    new_calves = 0
    for rn, r in calv_rows:
        d = parse_date(col(r, "Дата отёла"))
        inv = parse_inv(col(r, "Инв. № коровы"))
        cow, cands = resolve_inv(inv, d)
        raw = raw_of(h_calv, r)
        note = str(col(r, "Примечание") or "")
        fixed = isinstance(col(r, "Дата отёла"), str)
        if not cow:
            rep.issue(t_calv, rn, "animal_not_found", "error",
                      f"Корова инв. № {inv} не найдена на дату {d:%d.%m.%Y}", raw,
                      candidates=[{"animal_id": c} for c in cands])
            rep.sheets[t_calv]["review"] += 1
            continue
        sex_raw = col(r, "Пол телёнка")
        sex = SEX.get(norm_key(sex_raw)) if sex_raw else None
        if sex_raw and norm_key(sex_raw) in ("т", "б"):
            fixed = True
            rep.fix(t_calv, "sex", "Пол телёнка из сокращения", sex_raw, "тёлочка" if sex == "female" else "бычок")
        alive = "не выжил" not in note
        calf_inv = parse_inv(col(r, "Инв. № телёнка"))
        weight = parse_num(col(r, "Вес телёнка, кг"))
        calf_id = None
        if alive and calf_inv is not None:
            for cid in inv_index.get(calf_inv, []):
                cb = animals[cid].get("birth_date")
                if cb and abs((dt.date.fromisoformat(cb) - d).days) <= 1:
                    calf_id = cid
                    break
            if not calf_id:
                calf_id = f"c{rn:05d}"
                new_calves += 1
                animals[calf_id] = {
                    "id": calf_id, "inv": calf_inv, "inzh": None, "inzh_raw": None, "name": None,
                    "sex": sex or "male", "breed": animals[cow]["breed"], "birth_date": iso(d),
                    "origin": "own", "origin_country": None, "foreign_id": None, "arrival_date": None,
                    "dam_raw": inv, "dam_id": cow, "sire_bull_id": None, "sire_raw": None,
                    "status": "in_herd", "registry_status": None, "registry_group": None,
                    "current_group": None, "created_from": "calving_log", "note": None,
                    "source": {"sheet": t_calv, "row": rn}, "raw": raw, "weight_kg": weight,
                }
                inv_index[calf_inv].append(calf_id)
        lac_raw = parse_num(col(r, "№ лактации"))
        ease_raw = col(r, "Ход отёла")
        ev = {"id": f"calv-{rn}", "type": "calving", "animal_id": cow, "date": iso(d),
              "lactation_no": int(lac_raw) if lac_raw else None,
              "ease": CALVING_EASE.get(norm_key(ease_raw), "easy"),
              "twins": "двойня" in note, "retained_placenta": "последа" in note,
              "note": note or None,
              "calves": [{"animal_id": calf_id, "inv": calf_inv, "sex": sex, "weight_kg": weight, "alive": alive}],
              "source": {"sheet": t_calv, "row": rn}, "raw": raw, "match": "exact"}
        calvings.append(ev)
        if not lac_raw:
            rep.issue(t_calv, rn, "lactation_zero", "info",
                      "№ лактации = 0, номер рассчитан по порядку отёлов", raw, animal_id=cow)
            rep.sheets[t_calv]["fixed"] += 1
        elif ev["twins"]:
            rep.issue(t_calv, rn, "twins_incomplete", "info",
                      "Двойня записана одним телёнком — второй телёнок неизвестен", raw, animal_id=cow)
            rep.sheets[t_calv]["review"] += 1
        elif fixed:
            rep.sheets[t_calv]["fixed"] += 1
        else:
            rep.sheets[t_calv]["accepted"] += 1

    # link deferred disposals to calves from calving log
    for ev, inzh in deferred_disposals:
        rn = ev["source"]["row"]
        target = None
        for cid in inv_index.get(ev["inv"] or -1, []):
            c = animals[cid]
            if c["created_from"] == "calving_log" and c["birth_date"] and c["birth_date"] <= (ev["date"] or ""):
                if not c.get("disposal_date"):
                    target = cid
        if target:
            c = animals[target]
            c["inzh"] = inzh
            if inzh:
                inzh_index[inzh].append(target)
            c["status"] = DISPOSAL_STATUS[ev["kind"]]
            c["disposal_date"] = ev["date"]
            ev["animal_id"] = target
            ev["match"] = "inferred"
            disposals.append(ev)
            rep.sheets[t_dis]["fixed"] += 1
            rep.fix(t_dis, "calf_link", "Акт привязан к телёнку из журнала отёлов (по инв. № и дате)",
                    f"ИНЖ {inzh}, инв. {ev['inv']}", "телёнок из «Отёлов»")
        else:
            rep.issue(t_dis, rn, "animal_not_found", "error",
                      f"ИНЖ {inzh or ev['raw'].get('ИНЖ')} не найден ни в реестре, ни среди телят", ev["raw"])
            rep.sheets[t_dis]["review"] += 1
    for ev in disposals:
        if ev["match"] != "inferred":
            rep.sheets[t_dis]["fixed" if ev.pop("_fixed", False) else "accepted"] += 1
        ev.pop("_fixed", None)

    # dams
    for a in animals.values():
        if a["dam_id"] or a["dam_raw"] in (None, ""):
            continue
        b = dt.date.fromisoformat(a["birth_date"]) if a["birth_date"] else None
        if isinstance(a["dam_raw"], (int, float)):
            a["dam_id"], _ = resolve_inv(int(a["dam_raw"]), b)
        else:
            inzh, _ = normalize_inzh(a["dam_raw"])
            ids = inzh_index.get(inzh or "", [])
            a["dam_id"] = ids[0] if len(ids) == 1 else None

    # --- generic event sheets keyed by (inv, date)
    def by_inv(sheet_name: str, inv_col: str, date_col: str, make):
        title, header, rows = sheet(sheet_name)
        out = []
        for rn, r in rows:
            draw = col(r, date_col)
            d = parse_date(draw)
            inv = parse_inv(col(r, inv_col))
            raw = raw_of(header, r)
            aid, cands = resolve_inv(inv, d)
            if not aid:
                rep.issue(title, rn, "animal_not_found", "error",
                          f"Инв. № {inv} не найден на дату {d:%d.%m.%Y}" if d else f"Инв. № {inv} не найден",
                          raw, candidates=[{"animal_id": c} for c in cands])
                rep.sheets[title]["review"] += 1
                continue
            ev, fixed = make(rn, r, d, aid, raw)
            text_date = isinstance(draw, str) and not re.match(r"^\d{4}-\d{2}-\d{2}$", draw)
            fixed = fixed or text_date
            if text_date:
                rep.fix(title, "date", "Дата из текста приведена к дате", draw, d.strftime("%d.%m.%Y"))
            ev.update({"animal_id": aid, "date": iso(d), "source": {"sheet": title, "row": rn},
                       "raw": raw, "match": "exact"})
            out.append(ev)
            rep.sheets[title]["fixed" if fixed else "accepted"] += 1
        return out

    t_ins = sheets[norm_key("Осеменения")][0]

    def mk_ins(rn, r, d, aid, raw):
        bull_raw = col(r, "Бык")
        bull, bfix = parse_bull(bull_raw)
        if bfix:
            rep.fix(t_ins, "bull", "Бык найден по коду или кличке", bull_raw, bull)
        res = col(r, "Результат УЗИ")
        return {"id": f"ins-{rn}", "type": "insemination", "bull_id": bull, "bull_raw": bull_raw,
                "sexed": str(col(r, "Семя с заданным полом") or "").lower() == "да",
                "technician": col(r, "Техник"),
                "heat_detection": "synchronization" if str(col(r, "Как выявили готовность")).startswith("синх") else "observation",
                "check_date": iso(parse_date(col(r, "Дата УЗИ"))),
                "check_result": None if res is None else ("pregnant" if str(res).startswith("стел") else "open")}, bfix

    inseminations = by_inv("Осеменения", "Инв. №", "Дата", mk_ins)

    t_milk = sheets[norm_key("Контрольные дойки")][0]

    def mk_milk(rn, r, d, aid, raw):
        mraw = col(r, "Milk (kg)")
        milk = parse_num(mraw)
        fixed = isinstance(mraw, str)
        if fixed:
            rep.fix(t_milk, "number", "Число с запятой приведено к числу", mraw, milk)
        suspect = milk is not None and (milk == 99.9 or milk == 0)
        return {"id": f"milk-{rn}", "type": "milk_test", "milk_kg": milk,
                "fat_pct": parse_num(col(r, "Fat (%)")), "protein_pct": parse_num(col(r, "Protein (%)")),
                "scc_k": parse_num(col(r, "SCC (x1000/ml)")), "dim": parse_inv(col(r, "DIM")),
                "suspect": suspect}, fixed

    milk_tests = by_inv("Контрольные дойки", "Animal ID", "Test date", mk_milk)

    t_mov = sheets[norm_key("Перемещения")][0]

    def mk_mov(rn, r, d, aid, raw):
        fr_raw, to_raw = col(r, "Откуда"), col(r, "Куда")
        fr = GROUP_ALIASES.get(norm_key(fr_raw)) if fr_raw else None
        to = GROUP_ALIASES.get(norm_key(to_raw)) if to_raw else None
        fixed = False
        for a_raw, a_n in ((fr_raw, fr), (to_raw, to)):
            if a_raw and a_n and a_n != a_raw:
                fixed = True
                rep.fix(t_mov, "group", "Группа сведена к справочнику", a_raw, a_n)
        return {"id": f"mov-{rn}", "type": "movement", "from_group": fr, "to_group": to,
                "reason": col(r, "Основание"), "inferred": False}, fixed

    movements = by_inv("Перемещения", "Инв. №", "Дата", mk_mov)
    movements.sort(key=lambda m: (m["animal_id"], m["date"], m["source"]["row"]))
    last_group_before: dict[str, str] = {}
    for m in movements:
        if m["to_group"] is None:
            prev = last_group_before.get(m["animal_id"])
            m["to_group"] = prev
            m["inferred"] = True
            rep.fix(t_mov, "to_empty", "Пустое «Куда» после лечения — группа до Госпиталя",
                    "Госпиталь → (пусто)", f"Госпиталь → {prev}")
        if m["to_group"] != "Госпиталь":
            last_group_before[m["animal_id"]] = m["to_group"]
        else:
            last_group_before.setdefault(m["animal_id"], m["from_group"])
            last_group_before[m["animal_id"]] = m["from_group"] or last_group_before[m["animal_id"]]

    # --- vet procedures by INZH
    t_vp, h_vp, vp_rows = sheet("Ветмероприятия")
    vet_procedures = []
    for rn, r in vp_rows:
        d = parse_date(col(r, "Дата"))
        inzh_raw = col(r, "ИНЖ")
        inzh, ch = normalize_inzh(inzh_raw)
        raw = raw_of(h_vp, r)
        ids = inzh_index.get(inzh or "", [])
        if len(ids) > 1 and d:
            live = [i for i in ids if interval(animals[i])[0] <= d.isoformat() <= interval(animals[i])[1]
                    and not animals[i]["note"]]
            if len(live) == 1:
                ids, ch = live, True
                rep.fix(t_vp, "inzh_dup", "Дубль ИНЖ разведён по дате (номер без пометки «проверить»)",
                        inzh_raw, f"инв. № {animals[live[0]]['inv']}")
        if len(ids) != 1:
            rep.issue(t_vp, rn, "inzh_not_found" if not ids else "inzh_ambiguous", "error",
                      f"ИНЖ «{inzh_raw}» не найден в реестре" if not ids else f"ИНЖ {inzh} у нескольких животных",
                      raw, candidates=[{"animal_id": i} for i in ids])
            rep.sheets[t_vp]["review"] += 1
            continue
        if ch:
            rep.fix(t_vp, "inzh", "ИНЖ приведён к формату KZT + 9 цифр", inzh_raw, inzh)
        name = str(col(r, "Мероприятие"))
        code, kind = PROCEDURES.get(name, ("other", "test"))
        res_raw = col(r, "Результат")
        res = RESULT.get(norm_key(res_raw).rstrip(".")) if res_raw is not None else None
        if res_raw is not None and str(res_raw) != "отр.":
            ch = True
            rep.fix(t_vp, "result", "Результат исследования сведён к «отр./пол.»", res_raw,
                    "отр." if res == "negative" else "пол.")
        vet_procedures.append({
            "id": f"vp-{rn}", "type": "vet_procedure", "animal_id": ids[0], "date": iso(d),
            "procedure": name, "code": code, "kind": kind, "product": col(r, "Препарат / метод"),
            "batch_no": jsonable(col(r, "Серия")), "result": res if kind == "test" else None,
            "source": {"sheet": t_vp, "row": rn}, "raw": raw, "match": "normalized" if ch else "exact"})
        rep.sheets[t_vp]["fixed" if ch else "accepted"] += 1

    # --- vet journal (mixed animal key)
    t_vj, h_vj, vj_rows = sheet("Ветжурнал")
    treatments = []
    group_on: dict[str, list[tuple[str, str]]] = collections.defaultdict(list)
    for m in movements:
        group_on[m["animal_id"]].append((m["date"], m["to_group"]))
    calv_by_animal: dict[str, list[str]] = collections.defaultdict(list)
    for c in calvings:
        calv_by_animal[c["animal_id"]].append(c["date"])

    def group_at(aid: str, ds: str) -> str | None:
        g = None
        for d0, gr in group_on.get(aid, []):
            if d0 <= ds:
                g = gr
            else:
                break
        return g

    def in_herd_at(aid: str, ds: str) -> bool:
        s, e = interval(animals[aid])
        return s <= ds <= e

    name_index: dict[str, list[str]] = collections.defaultdict(list)
    for a in animals.values():
        if a["name"]:
            name_index[str(a["name"]).casefold()].append(a["id"])

    for rn, r in vj_rows:
        d = parse_date(col(r, "Дата"))
        ds = iso(d) or ""
        raw = raw_of(h_vj, r)
        animal_raw = str(jsonable(col(r, "Животное"))).strip()
        diag_raw = str(col(r, "Диагноз") or "")
        diag, cat = DIAG_ALIAS.get(norm_key(re.sub(r"\(.*?\)", "", diag_raw)), (diag_raw, "other"))
        quarter = (re.search(r"\((.*?)\)", diag_raw) or [None, None])[1]
        course = parse_num(col(r, "Курс, дн.")) or 0
        wd = parse_num(col(r, "Ожидание по молоку, дн.")) or 0
        ev = {"id": f"tr-{rn}", "type": "treatment", "date": ds, "diagnosis": diag,
              "diagnosis_raw": diag_raw, "category": cat, "quarter": quarter,
              "drug": col(r, "Препарат"), "dose": col(r, "Доза"), "route": col(r, "Способ введения"),
              "course_days": int(course), "milk_withdrawal_days": int(wd),
              "milk_ok_from": iso(d + dt.timedelta(days=int(course + wd))) if d else None,
              "vet": col(r, "Ветврач"), "source": {"sheet": t_vj, "row": rn}, "raw": raw}
        m = re.match(r"^(\d+)(?:\.0)?(?:\s+(.+))?$", animal_raw)
        if m:
            inv = int(m.group(1))
            aid, cands = resolve_inv(inv, d)
            if aid and m.group(2):
                if str(animals[aid]["name"] or "").casefold() != m.group(2).strip().casefold():
                    rep.issue(t_vj, rn, "name_mismatch", "warning",
                              f"Кличка «{m.group(2)}» не совпадает с кличкой инв. № {inv} "
                              f"(«{animals[aid]['name']}»)", raw, candidates=[{"animal_id": aid}], animal_id=aid)
                    rep.sheets[t_vj]["review"] += 1
                    continue
                rep.fix(t_vj, "num_name", "«Номер + кличка» — номер взят, кличка сверена", animal_raw, inv)
            if not aid:
                rep.issue(t_vj, rn, "animal_not_found", "error", f"Инв. № {inv} не найден на дату", raw,
                          candidates=[{"animal_id": c} for c in cands])
                rep.sheets[t_vj]["review"] += 1
                continue
            ev.update(animal_id=aid, match="exact")
            treatments.append(ev)
            rep.sheets[t_vj]["fixed" if m.group(2) else "accepted"] += 1
            continue
        # name only → candidates
        cands = [i for i in name_index.get(animal_raw.casefold(), []) if in_herd_at(i, ds)]
        scored = []
        for cid in cands:
            reasons = ["кличка совпадает", "в стаде на дату записи"]
            score = 0
            g = group_at(cid, ds)
            if g == "Госпиталь":
                reasons.append("в Госпитале в эту дату")
                score += 2
            if cat == "mastitis" and g and GROUP_KIND.get(g) == "lactating":
                reasons.append(f"дойная ({g})")
                score += 1
            if diag == "Задержание последа" or cat == "gyn":
                for cd in calv_by_animal.get(cid, []):
                    gap = (d - dt.date.fromisoformat(cd)).days if d else 999
                    if 0 <= gap <= (3 if diag == "Задержание последа" else 30):
                        reasons.append(f"отёл за {gap} дн. до записи")
                        score += 3
                        break
            if animals[cid]["sex"] != "female":
                score -= 5
                reasons = [x for x in reasons] + ["бычок — маловероятно"]
            scored.append((score, cid, reasons))
        scored.sort(key=lambda x: -x[0])
        best = [s for s in scored if s[0] == scored[0][0] and s[0] > 0] if scored else []
        cand_out = [{"animal_id": cid, "reasons": rs, "score": sc} for sc, cid, rs in scored[:8]]
        if len(best) == 1:
            ev.update(animal_id=best[0][1], match="inferred")
            treatments.append(ev)
            rep.issue(t_vj, rn, "name_only_inferred", "warning",
                      f"Только кличка «{animal_raw}» — предварительно привязано к лучшему из кандидатов ({len(scored)}), подтвердите",
                      raw, candidates=cand_out, animal_id=best[0][1])
        else:
            rep.issue(t_vj, rn, "name_only", "warning",
                      f"Только кличка «{animal_raw}» — {len(scored)} кандидатов в стаде на дату", raw,
                      candidates=cand_out)
        rep.sheets[t_vj]["review"] += 1

    # --- current group = last movement; reconcile with registry
    last_mov: dict[str, dict] = {}
    for m in movements:
        last_mov[m["animal_id"]] = m
    for a in animals.values():
        lm = last_mov.get(a["id"])
        if lm:
            a["current_group"] = lm["to_group"]
        if a["created_from"] == "registry" and a["status"] != a["registry_status"]:
            reg = a["registry_status"]
            if not (reg == "disposed" and a["status"] != "in_herd"):
                rep.issue(t_reg, a["source"]["row"], "status_mismatch", "warning",
                          f"Статус в реестре «{a['raw'].get('Статус')}», а по актам выбытия — "
                          f"{'в стаде' if a['status'] == 'in_herd' else 'выбыло'}", a["raw"], animal_id=a["id"])
        if a["status"] != "in_herd":
            a["current_group"] = None

    all_events = inseminations + calvings + milk_tests + treatments + vet_procedures + movements + disposals
    as_of = max(e["date"] for e in all_events if e["date"])
    as_of_d = dt.date.fromisoformat(as_of)

    # group mismatch
    for a in animals.values():
        lm = last_mov.get(a["id"])
        if a["status"] == "in_herd" and a["registry_group"] and lm and lm["to_group"] != a["registry_group"]:
            a["group_mismatch"] = {"registry": a["registry_group"], "movements": lm["to_group"]}

    # --- lactations
    calvings.sort(key=lambda c: (c["animal_id"], c["date"]))
    by_animal_calv: dict[str, list[dict]] = collections.defaultdict(list)
    for c in calvings:
        by_animal_calv[c["animal_id"]].append(c)
    milk_by_animal: dict[str, list[dict]] = collections.defaultdict(list)
    for mt in milk_tests:
        milk_by_animal[mt["animal_id"]].append(mt)
    for lst in milk_by_animal.values():
        lst.sort(key=lambda x: x["date"])

    lactations = []
    for aid, cs in by_animal_calv.items():
        a = animals[aid]
        for i, c in enumerate(cs):
            if not c["lactation_no"]:
                prev = cs[i - 1]["lactation_no"] if i else 0
                c["lactation_no"] = (prev or 0) + 1
            end = cs[i + 1]["date"] if i + 1 < len(cs) else a.get("disposal_date")
            tests = [mt for mt in milk_by_animal.get(aid, []) if mt["date"] >= c["date"] and (end is None or mt["date"] < end)]
            good = [t for t in tests if not t["suspect"] and t["milk_kg"] is not None]
            for t in tests:
                t["lactation_no"] = c["lactation_no"]
                t["dim_calc"] = (dt.date.fromisoformat(t["date"]) - dt.date.fromisoformat(c["date"])).days
            y305 = None
            if good:
                pts = sorted((t["dim_calc"], t["milk_kg"]) for t in good)
                last_day = min(305, (dt.date.fromisoformat(end) if end else as_of_d).toordinal() - dt.date.fromisoformat(c["date"]).toordinal())
                total, prev_d, prev_v = 0.0, 0, pts[0][1]
                for dd, vv in pts:
                    if dd > last_day:
                        break
                    total += (dd - prev_d) * (prev_v + vv) / 2
                    prev_d, prev_v = dd, vv
                total += max(0, last_day - prev_d) * prev_v
                y305 = round(total)
            lactations.append({
                "id": f"lac-{c['id']}", "animal_id": aid, "number": c["lactation_no"], "start_date": c["date"],
                "end_date": end, "calving_id": c["id"],
                "days": ((dt.date.fromisoformat(end) if end else as_of_d) - dt.date.fromisoformat(c["date"])).days,
                "yield_305": y305, "complete_305": bool(end) or (as_of_d - dt.date.fromisoformat(c["date"])).days >= 305,
                "peak_kg": max((t["milk_kg"] for t in good), default=None),
                "avg_fat": round(sum(t["fat_pct"] for t in good if t["fat_pct"]) / max(1, sum(1 for t in good if t["fat_pct"])), 2) if good else None,
                "avg_protein": round(sum(t["protein_pct"] for t in good if t["protein_pct"]) / max(1, sum(1 for t in good if t["protein_pct"])), 2) if good else None,
                "tests": len(tests),
            })

    # --- state on AS_OF
    ins_by_animal: dict[str, list[dict]] = collections.defaultdict(list)
    for e in inseminations:
        ins_by_animal[e["animal_id"]].append(e)
    for lst in ins_by_animal.values():
        lst.sort(key=lambda x: x["date"])
    tr_by_animal: dict[str, list[dict]] = collections.defaultdict(list)
    for t in treatments:
        tr_by_animal[t["animal_id"]].append(t)
    vp_by_animal: dict[str, list[dict]] = collections.defaultdict(list)
    for v in vet_procedures:
        vp_by_animal[v["animal_id"]].append(v)
    lac_by_animal: dict[str, list[dict]] = collections.defaultdict(list)
    for lac in lactations:
        lac_by_animal[lac["animal_id"]].append(lac)

    states = {}
    for a in animals.values():
        aid = a["id"]
        st: dict[str, Any] = {"animal_id": aid, "group": a["current_group"]}
        lacs = lac_by_animal.get(aid, [])
        cur_lac = lacs[-1] if lacs and lacs[-1]["end_date"] is None else None
        st["lactation_no"] = lacs[-1]["number"] if lacs else 0
        st["dim"] = (as_of_d - dt.date.fromisoformat(cur_lac["start_date"])).days if cur_lac else None
        last_calv = lacs[-1]["start_date"] if lacs else None
        ins = [e for e in ins_by_animal.get(aid, []) if not last_calv or e["date"] > last_calv]
        repro = None
        if ins:
            last = ins[-1]
            lost = a["status"] == "in_herd" and last["check_result"] == "pregnant" and (as_of_d - dt.date.fromisoformat(last["date"])).days > 300
            if lost:
                rep.issue(t_ins, last["source"]["row"], "pregnant_no_calving", "warning",
                          f"УЗИ «стельная» после осеменения {dt.date.fromisoformat(last['date']):%d.%m.%Y}, "
                          f"но отёла или прерывания нет уже {(as_of_d - dt.date.fromisoformat(last['date'])).days} дн.",
                          {"Инв. №": a["inv"], "Осеменение": dt.date.fromisoformat(last["date"]).strftime("%d.%m.%Y"),
                           "УЗИ": "стельная"}, animal_id=aid)
                repro = {"state": "open", "since": last["check_date"]}
            elif last["check_result"] == "pregnant":
                repro = {"state": "pregnant", "since": last["date"],
                         "days": (as_of_d - dt.date.fromisoformat(last["date"])).days,
                         "expected_calving": iso(dt.date.fromisoformat(last["date"]) + dt.timedelta(days=CONFIG["gestation_days"]))}
            elif last["check_result"] == "open":
                repro = {"state": "open", "since": last["check_date"]}
            else:
                repro = {"state": "inseminated", "since": last["date"],
                         "days": (as_of_d - dt.date.fromisoformat(last["date"])).days}
            fails = 0
            for e in reversed(ins):
                if e["check_result"] == "open":
                    fails += 1
                elif e["check_result"] == "pregnant":
                    break
            repro["attempts"] = len(ins)
            repro["consecutive_open"] = fails
        st["repro"] = repro
        active_tr = [t for t in tr_by_animal.get(aid, []) if t["date"] <= as_of and t["milk_ok_from"] and t["milk_ok_from"] > as_of]
        st["milk_withhold"] = None
        if active_tr:
            t = max(active_tr, key=lambda t: t["milk_ok_from"])
            st["milk_withhold"] = {"until": t["milk_ok_from"], "drug": t["drug"], "diagnosis": t["diagnosis_raw"], "treatment_id": t["id"]}
        st["on_treatment"] = any(
            t["date"] <= as_of < iso(dt.date.fromisoformat(t["date"]) + dt.timedelta(days=t["course_days"])) for t in tr_by_animal.get(aid, []))
        mts = [t for t in milk_by_animal.get(aid, []) if not t["suspect"]]
        st["last_milk"] = {"date": mts[-1]["date"], "kg": mts[-1]["milk_kg"], "scc_k": mts[-1]["scc_k"]} if mts and cur_lac else None
        leuk = [v for v in vp_by_animal.get(aid, []) if v["code"] == "leukosis" and v["result"] == "positive"]
        st["alarms"] = [{"code": "leukosis_positive", "date": v["date"], "text": f"Лейкоз: положительный результат {dt.date.fromisoformat(v['date']):%d.%m.%Y}"} for v in leuk[-1:]]
        # physiological state label
        kind = GROUP_KIND.get(a["current_group"] or "", None)
        if a["status"] != "in_herd":
            phys = "disposed"
        elif kind == "calves":
            phys = "calf"
        elif kind == "dry":
            phys = "dry"
        elif repro and repro["state"] == "pregnant":
            phys = "pregnant"
        elif repro and repro["state"] == "inseminated":
            phys = "inseminated"
        elif a["sex"] == "female" and (cur_lac or (kind == "heifers" and a["birth_date"] and (as_of_d - dt.date.fromisoformat(a["birth_date"])).days > 400)):
            phys = "open"
        elif a["sex"] == "male":
            phys = "bull_calf"
        else:
            phys = "young"
        st["phys"] = phys
        states[aid] = st

    # --- gaps
    herd_test_months = {t["date"][:7] for t in milk_tests}
    dry_periods: dict[str, list[tuple[str, str]]] = collections.defaultdict(list)
    for aid, lst in group_on.items():
        for i, (d0, g) in enumerate(lst):
            if GROUP_KIND.get(g or "") in ("dry", "maternity", "hospital"):
                d1 = lst[i + 1][0] if i + 1 < len(lst) else "9999-12-31"
                dry_periods[aid].append((d0, d1))
    gaps: dict[str, list[dict]] = collections.defaultdict(list)
    issue_animals = collections.Counter(i["animal_id"] for i in rep.issues if i["animal_id"] and i["status"] == "open")

    def months_between(a0: dt.date, a1: dt.date):
        y, m = a0.year, a0.month
        while (y, m) <= (a1.year, a1.month):
            yield f"{y:04d}-{m:02d}"
            m += 1
            if m == 13:
                y, m = y + 1, 1

    for a in animals.values():
        aid = a["id"]
        g = gaps[aid]
        if not a["inzh"]:
            g.append({"code": "no_inzh", "text": "Нет ИНЖ" if not a["inzh_raw"] else f"ИНЖ «{a['inzh_raw']}» не прошёл проверку"})
        if a["origin"] == "own":
            if not a["dam_id"]:
                g.append({"code": "no_dam", "text": "Не указана мать" if a["dam_raw"] in (None, "") else f"Мать «{a['dam_raw']}» не найдена"})
            if not a["sire_bull_id"] and a["created_from"] == "registry":
                g.append({"code": "no_sire", "text": "Не указан отец" if not a["sire_raw"] else f"Отец «{a['sire_raw']}» не найден в справочнике"})
        age_end = dt.date.fromisoformat(a.get("disposal_date") or as_of)
        if a["birth_date"]:
            age_m = (age_end - dt.date.fromisoformat(a["birth_date"])).days / 30.4
            if age_m > CONFIG["no_vet_events_age_months"] and not vp_by_animal.get(aid):
                g.append({"code": "no_vet_events", "text": "Старше 6 месяцев, но нет ни одного исследования или вакцинации"})
        if a["status"] == "in_herd":
            for code, label in (("tb", "туберкулёз"), ("brucellosis", "бруцеллёз")):
                tests = [v["date"] for v in vp_by_animal.get(aid, []) if v["code"] == code]
                if tests and (as_of_d - dt.date.fromisoformat(max(tests))).days > 365:
                    g.append({"code": "overdue_test", "text": f"Исследование на {label} просрочено: последнее {dt.date.fromisoformat(max(tests)):%d.%m.%Y}"})
        for li, lac in enumerate(lac_by_animal.get(aid, [])):
            if li == 0 and a["origin"] != "own":
                continue
            cd = dt.date.fromisoformat(lac["start_date"])
            ok = any(265 <= (cd - dt.date.fromisoformat(e["date"])).days <= 295 for e in ins_by_animal.get(aid, []))
            if not ok and cd.isoformat() > "2022-12-31":
                g.append({"code": "calving_no_insemination", "text": f"Отёл {cd:%d.%m.%Y} без осеменения за 265–295 дней до него"})
            if lac["days"] > CONFIG["lactation_no_tests_days"] and lac["tests"] == 0:
                g.append({"code": "lactation_no_milk_tests", "text": f"Лактация {lac['number']} — {lac['days']} дн. без контрольных доек"})
            # missed month
            start = cd + dt.timedelta(days=10)
            end = dt.date.fromisoformat(lac["end_date"]) if lac["end_date"] else as_of_d
            tested = {t["date"][:7] for t in milk_by_animal.get(aid, []) if t["date"] >= lac["start_date"] and (not lac["end_date"] or t["date"] < lac["end_date"])}
            if not tested:
                continue
            for mo in months_between(start, end):
                y, mm = map(int, mo.split("-"))
                m_start = dt.date(y, mm, 1)
                m_end = (dt.date(y + (mm == 12), mm % 12 + 1, 1) - dt.timedelta(days=1))
                if m_start < start or m_end > end or m_end > as_of_d:
                    continue
                if mo not in herd_test_months or mo in tested:
                    continue
                mid = dt.date(y, mm, 15).isoformat()
                if any(p0 <= mid < p1 for p0, p1 in dry_periods.get(aid, [])):
                    continue
                g.append({"code": "missed_milk_test_month", "month": mo,
                          "text": f"Пропуск: за {RU_MONTHS[mm - 1]} {y} нет контрольной дойки"})
        if a.get("group_mismatch"):
            gm = a["group_mismatch"]
            g.append({"code": "group_mismatch", "text": f"В реестре «{gm['registry']}», по перемещениям — «{gm['movements']}»"})
        if issue_animals.get(aid):
            g.append({"code": "unresolved_records", "text": f"Неразобранных записей: {issue_animals[aid]}"})

    # --- import report
    fixes_by_sheet = collections.defaultdict(list)
    for f in rep.fixes.values():
        fixes_by_sheet[f["sheet"]].append(f)
    sheets_report = []
    for name, s in rep.sheets.items():
        s["fixes"] = sorted(fixes_by_sheet.get(name, []), key=lambda f: -f["count"])
        s["issues"] = sum(1 for i in rep.issues if i["sheet"] == name)
        sheets_report.append(s)

    with open(path, "rb") as fh:
        sha = hashlib.sha256(fh.read()).hexdigest()

    for e in all_events:
        e.pop("_fixed", None)
        e.pop("raw", None)

    return {
        "meta": {"as_of_date": as_of, "file_name": os.path.basename(path), "file_sha256": sha,
                 "built_at": dt.datetime.now().isoformat(timespec="seconds"), "config": CONFIG},
        "groups": [{"name": g, "kind": k, "sort": i} for i, (g, k) in enumerate(GROUPS)],
        "bulls": bulls,
        "animals": list(animals.values()),
        "states": states,
        "gaps": gaps,
        "lactations": lactations,
        "events": {
            "insemination": inseminations, "calving": calvings, "milk_test": milk_tests,
            "treatment": treatments, "vet_procedure": vet_procedures, "movement": movements,
            "disposal": disposals,
        },
        "import": {"id": "imp-1", "file_name": os.path.basename(path), "file_sha256": sha,
                   "started_at": dt.datetime.now().isoformat(timespec="seconds"),
                   "sheets": sheets_report, "new_calves_from_calving_log": new_calves},
        "issues": rep.issues,
    }


def main() -> None:
    path = sys.argv[1] if len(sys.argv) > 1 else (sorted(glob.glob(os.path.join(ROOT, "data", "*.xlsx"))) or [None])[0]
    if not path:
        sys.exit("Положите Excel кейса в data/ или передайте путь аргументом")
    db = build(path)
    os.makedirs(OUT_DIR, exist_ok=True)
    out = os.path.join(OUT_DIR, "db.json")
    with open(out, "w", encoding="utf-8") as fh:
        json.dump(db, fh, ensure_ascii=False, separators=(",", ":"))
    herd = [a for a in db["animals"] if a["status"] == "in_herd"]
    print(f"OK {out}: животных {len(db['animals'])} (в стаде {len(herd)}), "
          f"issues {len(db['issues'])}, AS_OF {db['meta']['as_of_date']}, "
          f"{os.path.getsize(out) / 1e6:.1f} МБ")
    for s in db["import"]["sheets"]:
        print(f"  {s['sheet']:<18} строк {s['rows']:>6}  принято {s['accepted']:>6}  исправлено {s['fixed']:>6}  "
              f"на разбор {s['review']:>5}  отклонено {s['rejected']}")


if __name__ == "__main__":
    main()
