"""cull_risk_90d: will a cow be culled or die within the next 90 days.

Data: monthly snapshots (1st of each month) of every cow (lactation >= 1) in the herd,
built from the workbook fixtures (``web/mock/.data/db.json``), which use the same event
format as PostgreSQL. Label: a disposal of kind cull_sale / forced_cull / death within
(t, t+90]. A sale (bull calves, breeding stock) inside the window censors the row.

Honest validation (spec): train on snapshots whose 90-day window ends by 30.06.2025,
test on snapshots from 01.07.2025. Model choice uses only an inner time split inside
the training period; the test period is scored once, after the choice is locked.
"""

import argparse
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
import hashlib
import json
from pathlib import Path
import shutil
import tempfile

from .. import explain as shap
from ..features import cull_risk as F
from .conception import SEED, calibration, libraries, metrics

VERSION = "1.0.0"
HORIZON = 90
TRAIN_LABELS_END = date(2025, 6, 30)
TEST_FROM = date(2025, 7, 1)
INNER_LABELS_END = date(2024, 6, 30)
FIRST_SNAPSHOT = date(2022, 9, 1)
FLAG_SHARE = 0.10
CANDIDATES = [
    {"id": "logistic_0.05", "algorithm": "linear", "C": 0.05},
    {"id": "logistic_0.3", "algorithm": "linear", "C": 0.3},
    {"id": "logistic_2", "algorithm": "linear", "C": 2.0},
    {"id": "xgb_d2", "algorithm": "xgboost", "max_depth": 2, "n_estimators": 200, "learning_rate": 0.05, "min_child_weight": 20, "reg_lambda": 10},
    {"id": "xgb_d3", "algorithm": "xgboost", "max_depth": 3, "n_estimators": 300, "learning_rate": 0.03, "min_child_weight": 30, "reg_lambda": 20},
]


def db_events(db):
    """Fixture events -> per-animal list in the API format; inferred links stay out."""
    out = defaultdict(list)
    for kind, rows in db["events"].items():
        for e in rows:
            if not e.get("animal_id") or e.get("match") == "inferred" or not e.get("date"):
                continue
            payload = {k: v for k, v in e.items() if k not in {"id", "type", "animal_id", "date", "source", "match", "raw"}}
            out[e["animal_id"]].append({"id": e["id"], "type": kind, "event_date": e["date"], "payload": payload})
    return out


def month_starts(first, last):
    d = first
    while d <= last:
        yield d
        d = date(d.year + (d.month == 12), d.month % 12 + 1, 1)


def build_dataset(db, as_of):
    events = db_events(db)
    disposals = defaultdict(list)
    for e in db["events"].get("disposal", []):
        if e.get("animal_id") and e.get("date"):
            disposals[e["animal_id"]].append((date.fromisoformat(e["date"]), e.get("kind")))
    rows, censored = [], 0
    for a in db["animals"]:
        if a["sex"] != "female" or not a.get("birth_date"):
            continue
        evs = events.get(a["id"], [])
        if not any(e["type"] == "calving" for e in evs):
            continue
        out_days = sorted(disposals.get(a["id"], []))
        arrival = date.fromisoformat(a["arrival_date"]) if a.get("arrival_date") else None
        for t in month_starts(FIRST_SNAPSHOT, as_of - timedelta(days=HORIZON)):
            if date.fromisoformat(a["birth_date"]) > t or (arrival and arrival > t) or any(d <= t for d, _ in out_days):
                continue
            values = F.build_features(a, evs, t)
            if values["lactation_no"] < 1:
                continue
            window = [(d, k) for d, k in out_days if t < d <= t + timedelta(days=HORIZON)]
            if window and window[0][1] not in F.CULL_KINDS:
                censored += 1
                continue
            rows.append({"animal_id": a["id"], "t": t.isoformat(), "target": int(bool(window)), "features": values})
    return rows, {"censored_by_sale": censored}


def frame(rows, lib):
    df = lib["pd"].DataFrame([r["features"] for r in rows], columns=F.FEATURES)
    for f in F.NUMERIC_FEATURES:
        df[f] = df[f].astype(float)
    return df


def pipeline(candidate, lib):
    numeric = lib["Pipeline"]([("impute", lib["SimpleImputer"](strategy="median", add_indicator=True, keep_empty_features=True)),
                               ("scale", lib["StandardScaler"]())])
    pre = lib["ColumnTransformer"]([("numeric", numeric, list(F.NUMERIC_FEATURES)),
                                    ("categorical", lib["OneHotEncoder"](handle_unknown="ignore", min_frequency=20, sparse_output=False),
                                     list(F.CATEGORICAL_FEATURES))])
    if candidate["algorithm"] == "xgboost":
        from xgboost import XGBClassifier
        model = XGBClassifier(max_depth=candidate["max_depth"], n_estimators=candidate["n_estimators"],
                              learning_rate=candidate["learning_rate"], min_child_weight=candidate["min_child_weight"],
                              reg_lambda=candidate["reg_lambda"], subsample=0.8, colsample_bytree=0.8, tree_method="hist",
                              n_jobs=2, random_state=SEED, eval_metric="logloss")
    else:
        model = lib["LogisticRegression"](C=candidate["C"], max_iter=3000, random_state=SEED)
    return lib["Pipeline"]([("preprocess", pre), ("model", model)])


def end(row):
    return date.fromisoformat(row["t"]) + timedelta(days=HORIZON)


def at_threshold(y, scores, threshold, lib):
    np = lib["np"]
    y, scores = np.asarray(y), np.asarray(scores)
    flagged = scores >= threshold
    tp = int((flagged & (y == 1)).sum())
    return {"flagged_share": float(flagged.mean()), "precision": float(tp / flagged.sum()) if flagged.any() else None,
            "recall": float(tp / (y == 1).sum()) if (y == 1).any() else None,
            "lift": float((tp / flagged.sum()) / y.mean()) if flagged.any() and y.mean() > 0 else None}


def train(fixtures, output, as_of=None):
    lib = libraries()
    np = lib["np"]
    fixtures, output = Path(fixtures).resolve(), Path(output).resolve()
    if output.exists():
        raise ValueError("Выходной каталог должен быть новым")
    raw = fixtures.read_bytes()
    db = json.loads(raw)
    as_of = as_of or date.fromisoformat(db["meta"]["as_of_date"])
    rows, data_report = build_dataset(db, as_of)
    train_rows = [r for r in rows if end(r) <= TRAIN_LABELS_END]
    test_rows = [r for r in rows if date.fromisoformat(r["t"]) >= TEST_FROM]
    inner_fit = [r for r in train_rows if end(r) <= INNER_LABELS_END]
    inner_valid = [r for r in train_rows if date.fromisoformat(r["t"]) > INNER_LABELS_END]
    y = lambda rs: [r["target"] for r in rs]
    results = []
    with lib["threadpool_limits"](limits=2):
        for c in CANDIDATES:
            m = pipeline(c, lib).fit(frame(inner_fit, lib), y(inner_fit))
            s = m.predict_proba(frame(inner_valid, lib))[:, 1]
            results.append({"candidate": c, "validation": metrics(y(inner_valid), s, lib)})
        herd_valid = metrics(y(inner_valid), [float(np.mean(y(inner_fit)))] * len(inner_valid), lib)
        selected = min(results, key=lambda r: r["validation"]["log_loss"])
        final = pipeline(selected["candidate"], lib).fit(frame(train_rows, lib), y(train_rows))
        valid_scores = final.predict_proba(frame(inner_valid, lib))[:, 1]
        threshold = float(np.quantile(valid_scores, 1 - FLAG_SHARE))
        herd_rate = float(np.mean(y(train_rows)))
        test_scores = final.predict_proba(frame(test_rows, lib))[:, 1]
        best_logistic = min((r for r in results if r["candidate"]["algorithm"] == "linear"), key=lambda r: r["validation"]["log_loss"])
        logistic = pipeline(best_logistic["candidate"], lib).fit(frame(train_rows, lib), y(train_rows))
        logistic_scores = logistic.predict_proba(frame(test_rows, lib))[:, 1]
        seen = {r["animal_id"] for r in train_rows}
        unseen = np.asarray([r["animal_id"] not in seen for r in test_rows])
        test = {"model": metrics(y(test_rows), test_scores, lib),
                "logistic": metrics(y(test_rows), logistic_scores, lib),
                "herd_rate": metrics(y(test_rows), [herd_rate] * len(test_rows), lib),
                "unseen_animals": metrics(np.asarray(y(test_rows))[unseen], test_scores[unseen], lib) if unseen.any() and len(set(np.asarray(y(test_rows))[unseen])) == 2 else None,
                "at_threshold": at_threshold(y(test_rows), test_scores, threshold, lib),
                "calibration": calibration(y(test_rows), test_scores, lib)}
        tframe = frame(train_rows, lib)
        names = list(final.named_steps["preprocess"].get_feature_names_out())
        explain = {"method": "tree_shap" if selected["candidate"]["algorithm"] == "xgboost" else "linear_shap",
                   "background": [float(x) for x in shap.background(final, tframe)],
                   "columns": shap.column_groups(names, F.FEATURES)}
        importance = shap.global_importance(shap.contributions(final, tframe, explain), F.FEATURE_LABELS)
    sel = test["model"]
    gate = {"beats_herd_rate_log_loss": sel["log_loss"] < test["herd_rate"]["log_loss"],
            "beats_herd_rate_brier": sel["brier"] < test["herd_rate"]["brier"],
            "roc_auc_above_0_5": (sel["roc_auc"] or 0) > 0.5}
    serving = all(gate.values())
    versions = {"scikit-learn": lib["sklearn"].__version__, "numpy": np.__version__, "pandas": lib["pd"].__version__}
    identity = json.dumps({"c": selected["candidate"], "v": versions, "f": F.FEATURES_VERSION, "src": hashlib.sha256(raw).hexdigest()}, sort_keys=True)
    model_version = "cull-risk-90d-" + hashlib.sha256(identity.encode()).hexdigest()[:12]
    summarize = lambda rs: {"n": len(rs), "animals": len({r["animal_id"] for r in rs}), "positives": sum(y(rs)),
                            "snapshots": [min(r["t"] for r in rs), max(r["t"] for r in rs)] if rs else None}
    report = {"version": VERSION, "model": "cull_risk_90d", "model_version": model_version, "created_at": datetime.now(timezone.utc).isoformat(),
              "source": {"fixtures_sha256": hashlib.sha256(raw).hexdigest(), "file_sha256": db["meta"].get("file_sha256"), "as_of": as_of.isoformat()},
              "target": "Выбраковка или падёж в ближайшие 90 дней (продажи бычков и племпродажи исключены)",
              "data": {**data_report, "train": summarize(train_rows), "inner_fit": summarize(inner_fit),
                       "inner_validation": summarize(inner_valid), "test": summarize(test_rows)},
              "selected": selected["candidate"], "candidates": results, "herd_rate_validation": herd_valid,
              "test": test, "threshold": {"value": threshold, "rule": f"top_{int(FLAG_SHARE * 100)}pct_of_validation_snapshots"},
              "herd_rate": {"value": herd_rate, "definition": "share_of_training_snapshots_culled_or_dead_within_90_days"},
              "features_version": F.FEATURES_VERSION, "feature_schema": {"numeric": list(F.NUMERIC_FEATURES), "categorical": list(F.CATEGORICAL_FEATURES)},
              "explanation_method": explain["method"], "global_importance": importance,
              "serving_gate": gate, "ready_for_live_predictions": serving, "versions": versions}
    output.parent.mkdir(parents=True, exist_ok=True)
    tmp = Path(tempfile.mkdtemp(prefix=".cull-", dir=output.parent))
    try:
        lib["joblib"].dump({"pipeline": final, "metadata": report, "explain": explain}, tmp / "model.joblib", compress=3)
        report["model_sha256"] = hashlib.sha256((tmp / "model.joblib").read_bytes()).hexdigest()
        (tmp / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")
        (tmp / "metrics.json").write_text(json.dumps(summary(report), ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")
        tmp.rename(output)
    finally:
        if tmp.exists():
            shutil.rmtree(tmp)
    return report


def summary(report):
    return {"model": "cull_risk_90d", "model_version": report["model_version"], "trained_at": report["created_at"],
            "algorithm": report["selected"]["algorithm"], "candidate": report["selected"]["id"], "target": report["target"],
            "training": report["data"]["train"], "test_period": report["data"]["test"],
            "candidates": [{"id": r["candidate"]["id"], "algorithm": r["candidate"]["algorithm"], **{k: r["validation"][k] for k in ("log_loss", "roc_auc", "brier", "average_precision")}}
                           for r in report["candidates"]],
            "validation_herd_rate": report["herd_rate_validation"], "test": report["test"],
            "calibration": report["test"]["calibration"], "threshold": report["threshold"], "herd_rate": report["herd_rate"],
            "global_importance": report["global_importance"], "explanation_method": report["explanation_method"],
            "serving_gate": report["serving_gate"], "ready_for_live_predictions": report["ready_for_live_predictions"],
            "independent_validation_available": True}


def load(directory):
    directory = Path(directory)
    report = json.loads((directory / "report.json").read_text(encoding="utf-8"))
    if report["version"] != VERSION or hashlib.sha256((directory / "model.joblib").read_bytes()).hexdigest() != report["model_sha256"]:
        raise ValueError("Версия или контрольная сумма модели не совпадает")
    bundle = libraries()["joblib"].load(directory / "model.joblib")
    if bundle["metadata"]["feature_schema"] != {"numeric": list(F.NUMERIC_FEATURES), "categorical": list(F.CATEGORICAL_FEATURES)}:
        raise ValueError("Контракт признаков не соответствует модели")
    return bundle


def predict_many(bundle, items, t):
    """items: [(animal_id, animal, events)] -> {animal_id: prediction} for cows with lactation >= 1."""
    lib = libraries()
    ids, values = [], []
    for animal_id, animal, events in items:
        v = F.build_features(animal, events, t)
        if v["lactation_no"] >= 1:
            ids.append(animal_id)
            values.append(v)
    if not ids:
        return {}
    meta = bundle["metadata"]
    with lib["threadpool_limits"](limits=2):
        rows = shap.contributions(bundle["pipeline"], frame([{"features": v} for v in values], lib), bundle["explain"])
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    out = {}
    for animal_id, v, (base, phis) in zip(ids, values, rows):
        score, _, pp = shap.to_pp(base, phis)
        out[animal_id] = {"score": float(score), "herd_avg": float(meta["herd_rate"]["value"]),
                          "factors": shap.factors(pp, v, str(t), text=F.factor_text),
                          "model": "cull_risk_90d", "model_version": meta["model_version"], "computed_at": now}
    return out


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fixtures", type=Path, default=Path("web/mock/.data/db.json"))
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--promote", action="store_true")
    args = parser.parse_args(argv)
    report = train(args.fixtures, args.output)
    if args.promote:
        (args.output.resolve().parent / "CURRENT").write_text(args.output.resolve().name + "\n", encoding="utf-8")
    t = report["test"]
    print(json.dumps({"model_version": report["model_version"], "selected": report["selected"]["id"], "data": report["data"],
                      "test_model": t["model"], "test_herd": t["herd_rate"], "test_logistic": t["logistic"],
                      "at_threshold": t["at_threshold"], "ready": report["ready_for_live_predictions"]}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
