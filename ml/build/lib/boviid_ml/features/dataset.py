"""Training examples from a verified immutable stage package, with exclusion accounting."""

from collections import Counter, defaultdict
from datetime import date
import json
from pathlib import Path

from ..importer.pipeline import verify_package
from .build import HistoryEvent, build_conception_features


def read_rows(package, name):
    with (Path(package) / (name + ".jsonl")).open(encoding="utf-8") as stream:
        return [json.loads(line) for line in stream if line.strip()]


def accepted(record):
    match = record.get("match") or {}
    return (record["status"] == "ready" and match.get("registry_record_id")
            and match.get("method") in {"exact", "normalized"})


def build_conception_dataset(package, as_of, feature_builder=build_conception_features):
    manifest = verify_package(package)
    registry = {r["record_id"]: r for r in read_rows(package, "registry")}
    sources = {"insemination": read_rows(package, "inseminations"), "calving": read_rows(package, "calvings"),
               "milk_test": read_rows(package, "milk_tests"), "treatment": read_rows(package, "treatments")}
    history, insems, births = defaultdict(list), defaultdict(list), defaultdict(list)
    same_day = Counter()
    for kind, records in sources.items():
        for row in records:
            if not accepted(row) or not row["data"].get("event_date"):
                continue
            subject = row["match"]["registry_record_id"]
            day = date.fromisoformat(row["data"]["event_date"])
            if day > as_of:
                continue
            history[subject].append(HistoryEvent(row["record_id"], subject, kind, day, row["data"]))
            if kind == "insemination":
                insems[subject].append((day, row))
                same_day[(subject, day)] += 1
            elif kind == "calving":
                births[subject].append(day)
    for items in insems.values():
        items.sort(key=lambda item: (item[0], item[1]["record_id"]))
    examples, excluded, dropped, quality_flags = [], Counter(), [], Counter()
    for row in sources["insemination"]:
        data, match = row["data"], row.get("match") or {}
        subject = match.get("registry_record_id")
        animal = registry.get(subject)
        reason = None
        day = date.fromisoformat(data["event_date"]) if data.get("event_date") else None
        checked = date.fromisoformat(data["check_date"]) if data.get("check_date") else None
        if not accepted(row):
            reason = "unaccepted_or_inferred_service"
        elif not animal or animal["status"] != "ready" or animal["data"].get("sex") != "female":
            reason = "unaccepted_registry_or_not_female"
        elif not day or day > as_of:
            reason = "missing_or_future_service_date"
        elif same_day[(subject, day)] != 1:
            reason = "duplicate_service_day"
        elif not checked or data.get("check_result") not in {"pregnant", "open"}:
            reason = "missing_confirmed_label"
        elif checked > as_of:
            reason = "label_not_yet_available"
        elif not 21 <= (checked - day).days <= 90:
            # Dataset definition, not a clinical recommendation for when to scan.
            reason = "check_outside_dataset_window_21_90d"
        elif data.get("check_result") == "pregnant" and any(day < later <= checked for later, _ in insems[subject]):
            reason = "positive_check_has_multiple_possible_services"
        elif any(day <= birth <= checked for birth in births[subject]):
            reason = "calving_overlaps_label_window"
        if not reason:
            try:
                plan = {**data, "animal_id": subject}
                values, evidence = feature_builder(animal["data"], plan, history[subject])
            except ValueError:
                reason = "service_before_birth_or_arrival"
        if reason:
            excluded[reason] += 1
            dropped.append({"record_id": row["record_id"], "reason": reason})
            continue
        if any(day < later <= checked for later, _ in insems[subject]):
            # The workbook explicitly assigns the negative check to this row. Do
            # not manufacture a negative from the repeat, or drop most negatives
            # just because the repeat preceded the recorded check. Flag for audit.
            quality_flags["negative_check_recorded_after_repeat_service"] += 1
        examples.append({"record_id": row["record_id"], "animal_id": subject,
                         "event_date": day.isoformat(), "label_available_on": checked.isoformat(),
                         "target": int(data["check_result"] == "pregnant"), "features": values,
                         "feature_evidence": evidence, "source": row["source"]})
    examples.sort(key=lambda r: (r["event_date"], r["record_id"]))
    report = {"source_batch_id": manifest["batch_id"], "source_sha256": manifest["source"]["sha256"],
              "as_of": as_of.isoformat(), "source_services": len(sources["insemination"]),
              "examples": len(examples), "excluded": dict(sorted(excluded.items())),
              "quality_flags": dict(quality_flags),
              "classes": dict(Counter(str(row["target"]) for row in examples)),
              "availability_assumption": "strictly_before_service_dates_are_proxies_no_recording_timestamps",
              "target_definition": "recorded_ultrasound_pregnant_vs_open_21_to_90_days_after_service_not_live_birth"}
    assert report["source_services"] == len(examples) + sum(excluded.values())
    return examples, report, dropped
