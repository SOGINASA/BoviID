"""Load the verified workbook fixtures into PostgreSQL.

Input: ``web/mock/.data/db.json`` built from the customer's Excel by
``web/mock/build_fixtures.py`` (``npm run fixtures``). That file already follows the
API contract the UI and the Go handlers use, so the payloads are written as they are;
only string ids are replaced by deterministic UUIDs and bull codes by ``bulls.id``.

Output: one SQL script (a single transaction with ``COPY ... FROM STDIN``) for psql::

    python -m boviid_ml.dbload --fixtures web/mock/.data/db.json --output data/load.sql
    docker compose exec -T db psql -v ON_ERROR_STOP=1 -U boviid -d boviid < data/load.sql

No database driver is needed. The script refuses to run on a database that already
has animals unless it was generated with ``--replace``.
"""

import argparse
from collections import Counter, defaultdict

from datetime import date, timedelta
import io
import json
from pathlib import Path
import re
import uuid

NAMESPACE = uuid.UUID("6f1c2f8e-4d0b-5b7a-9a51-0c3e8f2b7d10")
INZH = re.compile(r"^KZT[0-9]{9}$")
EVENT_FIELDS_DROPPED = {"id", "type", "animal_id", "date", "source", "match", "raw"}
REPLACE_TABLES = ("predictions", "public_links", "audit_log", "import_issues", "animal_events", "import_batches",
                  "animal_gaps", "animal_state", "animal_identifiers", "animals", "bull_aliases", "bulls",
                  "breed_aliases", "breeds", "staff", "drugs", "diagnosis_aliases", "diagnoses", "procedure_types")


def uid(kind, value):
    return str(uuid.uuid5(NAMESPACE, f"{kind}:{value}"))


def dumps(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


class Script:
    def __init__(self):
        self.out = io.StringIO()

    def sql(self, text):
        self.out.write(text.rstrip() + "\n")

    def copy(self, table, columns, rows):
        rows = list(rows)
        if not rows:
            return 0
        self.sql(f"COPY {table} ({', '.join(columns)}) FROM STDIN WITH (FORMAT csv);")
        for row in rows:
            self.out.write(",".join(csv_field(v) for v in row) + "\n")
        self.out.write("\\.\n")
        return len(rows)


def csv_field(value):
    """PostgreSQL CSV: unquoted empty is NULL, every string is quoted (so "" stays empty)."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return repr(value)
    if isinstance(value, (dict, list)):
        value = dumps(value)
    return '"' + str(value).replace('"', '""') + '"'


def day(value):
    return date.fromisoformat(value) if value else None


def identifier_rows(animals, events_by_animal, as_of):
    """Inventory numbers are reused over time; the DB forbids overlapping periods."""
    raw = []
    for a in animals:
        first_event = min((e["date"] for e in events_by_animal.get(a["id"], []) if e.get("date")), default=None)
        start = a.get("birth_date") or a.get("arrival_date") or first_event or as_of
        end = a.get("disposal_date")
        if end and end < start:
            end = start
        if a.get("inv") is not None:
            raw.append(["inventory", str(a["inv"]), a["id"], start, end, None])
        inzh = a.get("inzh")
        if inzh and INZH.match(inzh):
            note = f"в источнике: {a['inzh_raw']}" if a.get("inzh_raw") and a["inzh_raw"] != inzh else None
            raw.append(["inzh", inzh, a["id"], start, None, note])
    by_value = defaultdict(list)
    for row in raw:
        by_value[(row[0], row[1])].append(row)
    kept, stats = [], Counter()
    for rows in by_value.values():
        rows.sort(key=lambda r: (r[3], r[2]))
        for previous, current in zip(rows, rows[1:]):
            if previous[4] is None or previous[4] >= current[3]:
                trimmed = (day(current[3]) - timedelta(days=1)).isoformat()
                if trimmed < previous[3]:
                    previous.append("drop")
                else:
                    previous[4] = trimmed
                    stats[f"{previous[0]}_period_trimmed"] += 1
        for row in rows:
            if row[-1] == "drop":
                stats[f"{row[0]}_overlap_dropped"] += 1
                continue
            kind, value, animal, start, end, note = row[:6]
            kept.append((uid("ident", f"{kind}:{value}:{animal}"), uid("animal", animal), kind, value, start, end, note))
    return kept, stats


def build(db, replace=False):
    as_of = db["meta"]["as_of_date"]
    s = Script()
    batch_id = uid("batch", db["meta"]["file_sha256"])
    bulls = {b["id"]: b for b in db["bulls"]}
    bull_uuid = {code: uid("bull", code) for code in bulls}
    animals = db["animals"]
    animal_ids = {a["id"] for a in animals}
    aid = lambda value: uid("animal", value) if value in animal_ids else None
    events = {t: [e for e in rows if e.get("animal_id") in animal_ids] for t, rows in db["events"].items()}
    by_animal = defaultdict(list)
    for rows in events.values():
        for e in rows:
            by_animal[e["animal_id"]].append(e)

    s.sql("\\set ON_ERROR_STOP on")
    s.sql("BEGIN;")
    if replace:
        s.sql(f"TRUNCATE {', '.join(REPLACE_TABLES)} CASCADE;")
    else:
        s.sql("DO $$ BEGIN IF EXISTS (SELECT 1 FROM animals) THEN RAISE EXCEPTION "
              "'В базе уже есть животные: сгенерируйте скрипт с --replace'; END IF; END $$;")
    for g in db["groups"]:
        s.sql("INSERT INTO groups(name,kind,sort) VALUES (%s,%s,%d) ON CONFLICT(name) DO NOTHING;"
              % (literal(g["name"]), literal(g["kind"]), int(g["sort"])))

    breeds = sorted({a["breed"] for a in animals if a.get("breed")} | {b["breed"] for b in db["bulls"] if b.get("breed")})
    breed_id = {name: uid("breed", name) for name in breeds}
    counts = {"breeds": s.copy("breeds", ["id", "name"], [(breed_id[n], n) for n in breeds])}
    counts["bulls"] = s.copy("bulls", ["id", "code", "name", "breed_id", "supplier", "country"],
                             [(bull_uuid[c], c, b["name"], breed_id.get(b.get("breed")), b.get("supplier"), b.get("country"))
                              for c, b in bulls.items()])

    staff = {(e["technician"], "technician") for e in events.get("insemination", []) if e.get("technician")}
    staff |= {(e["vet"], "vet") for e in events.get("treatment", []) if e.get("vet")}
    counts["staff"] = s.copy("staff", ["name", "role"], sorted(staff))
    drugs = defaultdict(Counter)
    for e in events.get("treatment", []):
        if e.get("drug"):
            drugs[e["drug"]][(int(e.get("course_days") or 0), int(e.get("milk_withdrawal_days") or 0), e.get("route"), e.get("dose"))] += 1
    counts["drugs"] = s.copy("drugs", ["name", "default_course_days", "default_milk_withdrawal_days", "default_route", "default_dose"],
                             [(name, *c.most_common(1)[0][0]) for name, c in sorted(drugs.items())])
    diagnoses = {}
    for e in events.get("treatment", []):
        if e.get("diagnosis"):
            diagnoses.setdefault(e["diagnosis"], e.get("category") or "прочее")
    counts["diagnoses"] = s.copy("diagnoses", ["name", "category"], sorted(diagnoses.items()))
    procedures = {}
    for e in events.get("vet_procedure", []):
        if e.get("procedure") and e.get("kind") in {"vaccination", "test"}:
            procedures.setdefault(e["procedure"], (e["kind"], e.get("product")))
    counts["procedure_types"] = s.copy("procedure_types", ["name", "kind", "default_product"],
                                       [(n, k, p) for n, (k, p) in sorted(procedures.items())])

    imp = dict(db.get("import") or {})
    started = imp.pop("started_at", None) or db["meta"].get("built_at")
    imp.pop("id", None)
    # Upsert: an upload through the API has already created this batch as «running».
    s.sql("INSERT INTO import_batches (id, file_name, file_sha256, status, started_at, finished_at, stats) VALUES "
          f"({literal(batch_id)}, {literal(db['meta']['file_name'])}, {literal(db['meta']['file_sha256'])}, 'done', "
          f"{literal(started)}, now(), {literal(dumps(imp))}::jsonb) ON CONFLICT (id) DO UPDATE SET status = 'done', "
          "finished_at = now(), stats = EXCLUDED.stats, error = NULL;")

    counts["animals"] = s.copy("animals", ["id", "sex", "birth_date", "breed_id", "name", "origin", "origin_country", "foreign_id",
                                           "arrival_date", "sire_bull_id", "status", "created_from"],
                               [(uid("animal", a["id"]), a["sex"], a.get("birth_date"), breed_id.get(a.get("breed")), a.get("name"),
                                 a.get("origin") or "own", a.get("origin_country"), a.get("foreign_id"), a.get("arrival_date"),
                                 bull_uuid.get(a.get("sire_bull_id")), a["status"], a.get("created_from") or "registry")
                                for a in animals])
    s.sql("CREATE TEMP TABLE dam_stage (id uuid, dam_id uuid) ON COMMIT DROP;")
    s.copy("dam_stage", ["id", "dam_id"], [(uid("animal", a["id"]), aid(a["dam_id"])) for a in animals if aid(a.get("dam_id"))])
    s.sql("UPDATE animals a SET dam_id = d.dam_id FROM dam_stage d WHERE a.id = d.id;")

    identifiers, id_stats = identifier_rows(animals, by_animal, as_of)
    counts["animal_identifiers"] = s.copy("animal_identifiers", ["id", "animal_id", "kind", "value", "valid_from", "valid_to", "note"], identifiers)

    # Treatment course end and milk withdrawal end, exactly as the Go API recomputes them.
    course_end, milk = {}, {}
    for e in events.get("treatment", []):
        start = day(e["date"])
        end = (start + timedelta(days=int(e.get("course_days") or 0))).isoformat()
        until = (start + timedelta(days=int(e.get("course_days") or 0) + int(e.get("milk_withdrawal_days") or 0))).isoformat()
        a = e["animal_id"]
        course_end[a] = max(course_end.get(a, end), end)
        if a not in milk or until >= milk[a][0]:
            milk[a] = (until, e.get("drug"), e.get("diagnosis"), uid("event", e["id"]))
    s.sql("CREATE TEMP TABLE state_stage (animal_id uuid, group_name text, phys text, lactation_no int, dim int, repro_days int, "
          "last_milk_kg numeric, treatment_until date, milk_withhold_until date, milk_withhold_drug text, "
          "milk_withhold_diagnosis text, milk_withhold_treatment_id uuid, on_treatment boolean) ON COMMIT DROP;")
    state_rows = []
    for a in animals:
        st = db["states"].get(a["id"]) or {}
        m = milk.get(a["id"], (None, None, None, None))
        state_rows.append((uid("animal", a["id"]), st.get("group"), st.get("phys") or "young", int(st.get("lactation_no") or 0),
                           st.get("dim"), (st.get("repro") or {}).get("days"), (st.get("last_milk") or {}).get("kg"),
                           course_end.get(a["id"]), *m, bool(st.get("on_treatment"))))
    counts["animal_state"] = s.copy("state_stage", ["animal_id", "group_name", "phys", "lactation_no", "dim", "repro_days", "last_milk_kg",
                                                    "treatment_until", "milk_withhold_until", "milk_withhold_drug", "milk_withhold_diagnosis",
                                                    "milk_withhold_treatment_id", "on_treatment"], state_rows)
    s.sql("INSERT INTO animal_state (animal_id, group_id, phys, lactation_no, dim, repro_days, last_milk_kg, treatment_until, "
          "milk_withhold_until, milk_withhold_drug, milk_withhold_diagnosis, milk_withhold_treatment_id, on_treatment) "
          "SELECT s.animal_id, g.id, s.phys, s.lactation_no, s.dim, s.repro_days, s.last_milk_kg, s.treatment_until, "
          "s.milk_withhold_until, s.milk_withhold_drug, s.milk_withhold_diagnosis, s.milk_withhold_treatment_id, s.on_treatment "
          "FROM state_stage s LEFT JOIN groups g ON g.name = s.group_name;")

    gaps = {(uid("animal", a), g["code"], g["text"]) for a, rows in db["gaps"].items() if a in animal_ids for g in rows}
    counts["animal_gaps"] = s.copy("animal_gaps", ["animal_id", "code", "detail"], sorted(gaps))

    event_rows = []
    for a in animals:
        src = a.get("source") or {}
        if not src.get("sheet"):
            continue
        if a.get("birth_date"):
            sex = "тёлочка" if a["sex"] == "female" else "бычок"
            event_rows.append(event_row(uid("event", "birth-" + a["id"]), a["id"], "birth", a["birth_date"], batch_id, src,
                                        {"title": "Рождение", "summary": sex}, a.get("raw") or {}))
        if a.get("arrival_date") and a.get("origin") != "own":
            summary = " · ".join(x for x in ("импорт" if a.get("origin") == "import" else "покупка", a.get("origin_country"), a.get("foreign_id")) if x)
            event_rows.append(event_row(uid("event", "arr-" + a["id"]), a["id"], "arrival", a["arrival_date"], batch_id, src,
                                        {"title": "Поступление", "summary": summary}, a.get("raw") or {}))
    for kind, rows in events.items():
        for e in rows:
            payload = {k: v for k, v in e.items() if k not in EVENT_FIELDS_DROPPED}
            if kind == "insemination":
                bull = bulls.get(e.get("bull_id"))
                payload["bull_id"] = bull_uuid.get(e.get("bull_id"))
                payload["bull"] = bull["name"] if bull else e.get("bull_raw")
                payload["bull_code"] = bull["code"] if bull else None
            if kind == "calving":
                payload["calves"] = [{**c, "animal_id": aid(c.get("animal_id"))} for c in e.get("calves") or []]
            event_id = uid("event", e["id"])
            event_rows.append(event_row(event_id, e["animal_id"], kind, e["date"], batch_id, e["source"], payload, e.get("raw") or {}, e.get("match")))
            if kind == "insemination" and e.get("check_date") and e.get("check_result") in {"pregnant", "open"}:
                event_rows.append(event_row(uid("event", e["id"] + "-us"), e["animal_id"], "pregnancy_check", e["check_date"], batch_id,
                                            e["source"], {"result": e["check_result"], "insemination_id": event_id}, {}, e.get("match")))
    counts["animal_events"] = s.copy("animal_events", ["id", "animal_id", "type", "event_date", "source", "import_batch_id", "source_sheet",
                                                       "source_row", "raw", "payload", "match_confidence"], event_rows)

    issues = [(uid("issue", i["id"]), batch_id, i["sheet"], int(i["row"]), i["code"], i["severity"], i["message"], i.get("raw") or {},
               [{**c, "animal_id": aid(c.get("animal_id"))} if isinstance(c, dict) else c for c in i.get("candidates") or []],
               aid(i.get("animal_id")), i.get("status") or "open") for i in db["issues"]]
    counts["import_issues"] = s.copy("import_issues", ["id", "batch_id", "sheet", "row", "code", "severity", "message", "raw",
                                                       "candidates", "animal_id", "status"], issues)
    s.sql("COMMIT;")
    s.sql("ANALYZE;")
    return s.out.getvalue(), {"as_of": as_of, "batch_id": batch_id, "rows": counts, "identifier_fixes": dict(id_stats)}


def event_row(event_id, animal, kind, when, batch_id, source, payload, raw, match="exact"):
    match = match if match in {"exact", "normalized", "inferred", "manual"} else "exact"
    return (event_id, uid("animal", animal), kind, when, "import", batch_id, source["sheet"], int(source["row"]), raw, payload, match)


def literal(text):
    return "'" + str(text).replace("'", "''") + "'"


def main(argv=None):
    parser = argparse.ArgumentParser(description="Excel fixtures (db.json) -> SQL script for PostgreSQL")
    parser.add_argument("--fixtures", type=Path, default=Path("web/mock/.data/db.json"))
    parser.add_argument("--output", type=Path, default=Path("data/load.sql"))
    parser.add_argument("--replace", action="store_true", help="очистить животных и импорт перед загрузкой (пользователи и группы сохраняются)")
    args = parser.parse_args(argv)
    db = json.loads(args.fixtures.read_text(encoding="utf-8"))
    script, report = build(db, args.replace)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(script, encoding="utf-8", newline="\n")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
