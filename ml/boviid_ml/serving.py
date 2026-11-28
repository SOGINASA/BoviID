"""Conception predictions for the Go API: DB-format snapshot -> training features -> SHAP.

The Go API (and the dev mock) send one animal with its events exactly as stored in
PostgreSQL (``animal_events.payload``). This module maps those payloads back to the
field names the model was trained on, so features are built by the same code
(``features/conception_v2.py``) as during training.
"""

from datetime import date
import json
import os
from pathlib import Path
import threading

from .features.build import HistoryEvent

CONTRACT_VERSION = 1
MAX_EVENTS = 20000
# The workbook stores the Russian wording; the API stores a code. Training saw the wording.
HEAT_DETECTION = {"observation": "наблюдение", "synchronization": "синхронизация"}
EVENT_TYPES = {"insemination", "calving", "milk_test", "treatment"}

_lock = threading.Lock()
_cache = {}


class ModelNotReady(Exception):
    pass


def artifacts_root():
    return Path(os.environ.get("ML_ARTIFACTS_DIR") or Path(__file__).resolve().parents[1] / "artifacts")


def conception_dir():
    explicit = os.environ.get("CONCEPTION_MODEL_DIR")
    if explicit:
        return Path(explicit)
    pointer = artifacts_root() / "conception" / "CURRENT"
    if not pointer.is_file():
        return None
    name = pointer.read_text(encoding="utf-8").strip()
    if not name or "/" in name or "\\" in name or name.startswith("."):
        raise ModelNotReady("Некорректный указатель CURRENT")
    return pointer.parent / name


def load_conception():
    """Load once; returns None when no trained artifact is configured."""
    directory = conception_dir()
    if directory is None or not (directory / "model.joblib").is_file():
        return None
    key = str(directory.resolve())
    with _lock:
        if key not in _cache:
            from .models.conception_v2 import load_candidate
            try:
                _cache[key] = load_candidate(directory)
            except (ValueError, OSError, RuntimeError, KeyError, ImportError) as error:
                raise ModelNotReady("Артефакт модели не загружен: " + type(error).__name__) from error
        return _cache[key]


def models():
    directory = conception_dir()
    if directory is None or not (directory / "metrics.json").is_file():
        return {"models": []}
    return {"models": [json.loads((directory / "metrics.json").read_text(encoding="utf-8"))]}


def _iso(value, field, required=True):
    if value is None and not required:
        return None
    if not isinstance(value, str):
        raise ValueError(field)
    return date.fromisoformat(value).isoformat()


def _text(value, field):
    if value is None:
        return None
    if not isinstance(value, str) or len(value) > 200:
        raise ValueError(field)
    return value.strip() or None


def _number(payload, *names):
    for name in names:
        value = payload.get(name)
        if isinstance(value, bool):
            continue
        if isinstance(value, (int, float)):
            return value
        if isinstance(value, str):
            try:
                return float(value.replace(",", "."))
            except ValueError:
                continue
    return None


def history_from_events(animal_id, events):
    if not isinstance(events, list) or len(events) > MAX_EVENTS:
        raise ValueError("events")
    rows = []
    for event in events:
        if not isinstance(event, dict) or event.get("animal_id") != animal_id or not isinstance(event.get("id"), str):
            raise ValueError("event")
        kind = event.get("type")
        payload = event.get("payload") or {}
        if not isinstance(payload, dict):
            raise ValueError("payload")
        # Training used only exact/normalized matches; inferred links stay out of the history.
        if kind not in EVENT_TYPES or event.get("review_required") is True:
            continue
        day = date.fromisoformat(_iso(event.get("event_date"), "event_date"))
        if kind == "insemination":
            result = payload.get("check_result")
            data = {"check_date": _iso(payload.get("check_date"), "check_date", required=False),
                    "check_result": result if result in {"pregnant", "open"} else None}
        elif kind == "calving":
            data = {"lactation_no": _number(payload, "lactation_no")}
        elif kind == "milk_test":
            data = {"milk_kg": _number(payload, "milk_kg"), "scc_k": _number(payload, "scc_k"),
                    "fat_pct": _number(payload, "fat_pct"), "protein_pct": _number(payload, "protein_pct"),
                    "days_in_milk": _number(payload, "days_in_milk", "dim"), "suspect": payload.get("suspect") is True}
        else:
            data = {}
        rows.append(HistoryEvent(event["id"], animal_id, kind, day, data))
    return rows


def plan_from_request(animal_id, plan):
    if not isinstance(plan, dict):
        raise ValueError("plan")
    code, name = _text(plan.get("bull_code"), "bull_code"), _text(plan.get("bull_name"), "bull_name")
    sexed = plan.get("sexed")
    if sexed is not None and not isinstance(sexed, bool):
        raise ValueError("sexed")
    heat = plan.get("heat_detection")
    if heat is not None and heat not in HEAT_DETECTION:
        raise ValueError("heat_detection")
    technician = _text(plan.get("technician"), "technician")
    unknown = [field for field, value in (("bull", code or name), ("sexed", sexed), ("heat_detection", heat),
                                          ("technician", technician)) if value is None]
    features_plan = {"animal_id": animal_id, "event_date": _iso(plan.get("date"), "date"),
                     # The catalogue alias table resolves a bull by code first, then by name.
                     "bull_raw": code or name,
                     # Workbook: «Семя с заданным полом» = «да» or empty; conventional == empty.
                     "sexed": True if sexed else None,
                     "heat_detection_raw": HEAT_DETECTION.get(heat), "technician": technician}
    display = {"bull": f"{name} ({code})" if name and code else (code or name), "technician": technician}
    return features_plan, unknown, display


def predict_conception(request):
    if not isinstance(request, dict) or request.get("contract_version") != CONTRACT_VERSION:
        raise ValueError("contract_version")
    as_of = _iso(request.get("as_of"), "as_of")
    animal = request.get("animal")
    if not isinstance(animal, dict) or not isinstance(animal.get("id"), str):
        raise ValueError("animal")
    animal_id = animal["id"]
    plan, unknown, display = plan_from_request(animal_id, request.get("plan"))
    if plan["event_date"] > as_of:
        raise ValueError("date_after_as_of")
    profile = {"birth_date": _iso(animal.get("birth_date"), "birth_date", required=False),
               "arrival_date": _iso(animal.get("arrival_date"), "arrival_date", required=False),
               "breed": _text(animal.get("breed"), "breed")}
    history = history_from_events(animal_id, request.get("events"))
    bundle = load_conception()
    if bundle is None or not bundle["metadata"].get("ready_for_live_predictions"):
        raise ModelNotReady("Модель не обучена или не прошла проверку качества")
    from .models.conception_v2 import predict_history
    result, evidence = predict_history(bundle, profile, plan, history, unknown=unknown, display=display)
    result.pop("ready_for_live_predictions", None)
    result["target_date"] = plan["event_date"]
    result["evidence_ids"] = [row["id"] for row in evidence]
    return result
