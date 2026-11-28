"""Pre-2026 rolling model selection. The previously seen 2026 test is diagnostic only.

v2.1 replaces the HistGradientBoosting candidates with XGBoost (explainable with exact
TreeSHAP), adds the herd-rate baseline, SHAP explanations in percentage points,
metrics.json and a serving gate. The selection rule itself is unchanged."""

import argparse
from datetime import date, datetime, timezone
from functools import partial
import hashlib
import json
from pathlib import Path
import shutil
import tempfile

from .. import explain as shap
from ..features import build as v1
from ..features import conception_v2 as v2
from ..features.dataset import build_conception_dataset, read_rows
from .conception import SEED, calibration, libraries, metrics, split_summary

VERSION = "2.1.0"
SUPPORTED_VERSIONS = {"2.1.0"}
HERD_RATE_FROM = "2025-01-01"
DEVELOPMENT_END = date(2026, 1, 1)
FOLDS = (("2024-01-01", "2024-07-01"), ("2024-07-01", "2025-01-01"),
         ("2025-01-01", "2025-07-01"), ("2025-07-01", "2026-01-01"))
CANDIDATES = [
    {"id": "v1_reference", "profile": "v1", "algorithm": "linear", "C": 0.05},
    *[{"id": f"v2_linear_{c}", "profile": "v2", "algorithm": "linear", "C": c} for c in (0.01, 0.05, 0.2)],
    *[{"id": f"v2_spline_{c}", "profile": "v2", "algorithm": "spline", "C": c} for c in (0.01, 0.05, 0.2, 1.0)],
    {"id": "v2_xgb_d2", "profile": "v2", "algorithm": "xgboost", "max_depth": 2, "n_estimators": 200,
     "learning_rate": 0.05, "min_child_weight": 20, "reg_lambda": 10},
    {"id": "v2_xgb_d3", "profile": "v2", "algorithm": "xgboost", "max_depth": 3, "n_estimators": 300,
     "learning_rate": 0.03, "min_child_weight": 30, "reg_lambda": 20},
]
SELECTION_RULE = {"minimum_log_loss_gain": 0.002, "minimum_winning_folds": 3,
                  "maximum_unseen_log_loss_regression": 0.01,
                  "criterion": "pooled_development_log_loss_with_stability_guards"}


def specification(profile):
    if profile not in {"v1", "v2"}:
        raise ValueError("Неизвестный профиль признаков")
    return v1 if profile == "v1" else v2


def make_frame(rows, profile, lib):
    spec = specification(profile)
    key = "legacy_features" if profile == "v1" else "features"
    frame = lib["pd"].DataFrame([r[key] for r in rows], columns=spec.FEATURES)
    for field in spec.NUMERIC_FEATURES:
        frame[field] = frame[field].astype(float)
    return frame


def pipeline(candidate, lib):
    from sklearn.preprocessing import SplineTransformer
    spec = specification(candidate["profile"])
    numeric = list(spec.NUMERIC_FEATURES)
    splines = [f for f in ("age_days", "estimated_dim", "milk_kg") if f in numeric] if candidate["algorithm"] == "spline" else []
    transforms = [("numeric", lib["Pipeline"]([
        ("impute", lib["SimpleImputer"](strategy="median", add_indicator=True, keep_empty_features=True)),
        ("scale", lib["StandardScaler"]()),
    ]), [f for f in numeric if f not in splines])]
    if splines:
        transforms.append(("splines", lib["Pipeline"]([
            ("impute", lib["SimpleImputer"](strategy="median", add_indicator=True, keep_empty_features=True)),
            ("basis", SplineTransformer(n_knots=4, degree=2, knots="uniform", extrapolation="constant", include_bias=False)),
            ("scale", lib["StandardScaler"]()),
        ]), splines))
    transforms.append(("categorical", lib["OneHotEncoder"](handle_unknown="ignore", min_frequency=10, sparse_output=False), list(spec.CATEGORICAL_FEATURES)))
    if candidate["algorithm"] == "xgboost":
        try:
            from xgboost import XGBClassifier
        except ImportError as error:
            raise RuntimeError('Установите зависимости: python -m pip install -e "./ml[training]"') from error
        model = XGBClassifier(max_depth=candidate["max_depth"], n_estimators=candidate["n_estimators"],
                              learning_rate=candidate["learning_rate"], min_child_weight=candidate["min_child_weight"],
                              reg_lambda=candidate["reg_lambda"], subsample=0.8, colsample_bytree=0.8,
                              tree_method="hist", n_jobs=2, random_state=SEED, eval_metric="logloss")
    else:
        model = lib["LogisticRegression"](C=candidate["C"], max_iter=2000, random_state=SEED)
    return lib["Pipeline"]([("preprocess", lib["ColumnTransformer"](transforms)), ("model", model)])


def rolling_split(rows, start, end):
    # Protect selection even if a caller accidentally supplies a full workbook.
    if end > DEVELOPMENT_END.isoformat() or start >= end:
        raise ValueError("Валидация должна завершаться до 2026 года")
    train = [r for r in rows if r["event_date"] < start and r["label_available_on"] < start]
    valid = [r for r in rows if start <= r["event_date"] < end and r["label_available_on"] < end]
    return train, valid


def choose_candidate(results):
    baseline = next(r for r in results if r["candidate"]["id"] == "v1_reference")
    eligible = []
    for result in results:
        gain = baseline["pooled"]["log_loss"] - result["pooled"]["log_loss"]
        wins = sum(a["metrics"]["log_loss"] < b["metrics"]["log_loss"] for a, b in zip(result["folds"], baseline["folds"]))
        unseen_ok = (result["unseen_animals"] is None or baseline["unseen_animals"] is None
                     or result["unseen_animals"]["log_loss"] <= baseline["unseen_animals"]["log_loss"] + SELECTION_RULE["maximum_unseen_log_loss_regression"])
        result["selection_checks"] = {"log_loss_gain": gain, "winning_folds": wins, "unseen_guard_passed": unseen_ok}
        if gain >= SELECTION_RULE["minimum_log_loss_gain"] and wins >= SELECTION_RULE["minimum_winning_folds"] and unseen_ok:
            eligible.append(result)
    return min(eligible, key=lambda r: r["pooled"]["log_loss"]) if eligible else baseline


def feature_audit(rows, aliases):
    return {"rows": len(rows), "bull_aliases": len(aliases),
            "bull_categories_v1": len({r["legacy_features"]["bull"] for r in rows}),
            "bull_categories_v2": len({r["features"]["bull"] for r in rows}),
            "unresolved_bull_rows": sum(r["features"]["bull"].startswith("unresolved:") for r in rows),
            "recorded_dim_available": sum(r["features"]["last_recorded_dim"] is not None for r in rows),
            "estimated_dim_without_calving": sum(r["features"]["estimated_dim"] is not None and r["features"]["days_since_calving"] is None for r in rows)}


def train(package, output, as_of, evaluate_reused_holdout=False):
    lib = libraries()
    np = lib["np"]
    package, output = Path(package).resolve(), Path(output).resolve()
    if output.exists() or output == package or package in output.parents or output in package.parents:
        raise ValueError("Выходной каталог должен быть новым и отдельно от пакета")
    if as_of < DEVELOPMENT_END:
        raise ValueError("Для этого протокола нужен срез не ранее 2026 года")
    aliases = v2.bull_aliases(read_rows(package, "bulls"))
    builder = partial(v2.build_features, aliases=aliases)
    # No 2026 examples/labels enter model selection.
    dev, data_report, _ = build_conception_dataset(package, date(2025, 12, 31), feature_builder=builder)
    legacy, _, _ = build_conception_dataset(package, date(2025, 12, 31))
    lookup = {r["record_id"]: r for r in legacy}
    if {r["record_id"] for r in dev} != set(lookup):
        raise ValueError("Базовая и новая модели должны сравниваться на одинаковых записях")
    for row in dev:
        row["legacy_features"] = lookup[row["record_id"]]["features"]
    source_root = Path(__file__).resolve().parents[1]
    code_hashes = {name: hashlib.sha256((source_root / name).read_bytes()).hexdigest() for name in
                   ("features/build.py", "features/dataset.py", "features/conception_v2.py", "models/conception.py", "models/conception_v2.py")}
    plan = {"version": VERSION, "seed": SEED, "development_end": DEVELOPMENT_END.isoformat(),
            "folds": FOLDS, "candidates": CANDIDATES, "selection_rule": SELECTION_RULE,
            "source_sha256": data_report["source_sha256"], "code_sha256": code_hashes,
            "previously_exposed_2026_test": True, "reused_holdout_allowed_for_selection": False}
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary = Path(tempfile.mkdtemp(prefix=".conception-v2-", dir=output.parent))
    try:
        (temporary / "selection_plan.json").write_text(json.dumps(plan, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        results, oof = [], {}
        herd_scores, herd_targets = [], []
        for start, end in FOLDS:
            fit, valid = rolling_split(dev, start, end)
            rate = float(np.mean([r["target"] for r in fit])) if fit else 0.5
            herd_scores.extend([rate] * len(valid))
            herd_targets.extend(r["target"] for r in valid)
        herd_baseline = {"description": "constant_positive_rate_of_each_fit_window", "pooled": metrics(herd_targets, herd_scores, lib)}
        with lib["threadpool_limits"](limits=2):
            for candidate in CANDIDATES:
                fold_reports, predictions, targets, unseen_flags, ids = [], [], [], [], []
                for start, end in FOLDS:
                    fit, valid = rolling_split(dev, start, end)
                    if len(fit) < 300 or len(valid) < 100 or len({r["target"] for r in fit}) != 2 or len({r["target"] for r in valid}) != 2:
                        raise ValueError("Недостаточно данных для временной проверки")
                    model = pipeline(candidate, lib)
                    model.fit(make_frame(fit, candidate["profile"], lib), [r["target"] for r in fit])
                    scores = model.predict_proba(make_frame(valid, candidate["profile"], lib))[:, 1]
                    y = [r["target"] for r in valid]
                    seen = {r["animal_id"] for r in fit}
                    fold_reports.append({"start": start, "end": end, "fit": split_summary(fit), "validation": split_summary(valid), "metrics": metrics(y, scores, lib)})
                    predictions.extend(scores); targets.extend(y); unseen_flags.extend(r["animal_id"] not in seen for r in valid)
                    ids.extend(r["record_id"] for r in valid)
                unseen_flags = np.asarray(unseen_flags)
                result = {"candidate": candidate, "folds": fold_reports, "pooled": metrics(targets, predictions, lib),
                          "unseen_animals": metrics(np.asarray(targets)[unseen_flags], np.asarray(predictions)[unseen_flags], lib) if unseen_flags.any() else None}
                results.append(result)
                oof[candidate["id"]] = [{"record_id": rid, "target": int(y), "score": float(score), "unseen_animal": bool(unseen)}
                                         for rid, y, score, unseen in zip(ids, targets, predictions, unseen_flags)]
        selected = choose_candidate(results)
        locked_selection = {"candidate": selected["candidate"], "selection_plan_sha256": hashlib.sha256((temporary / "selection_plan.json").read_bytes()).hexdigest(),
                            "selected_on": "pre_2026_rolling_validation_only"}
        (temporary / "locked_selection.json").write_text(json.dumps(locked_selection, indent=2) + "\n", encoding="utf-8")
        final = pipeline(selected["candidate"], lib)
        with lib["threadpool_limits"](limits=2):
            final.fit(make_frame(dev, selected["candidate"]["profile"], lib), [r["target"] for r in dev])
        spec = specification(selected["candidate"]["profile"])
        frame = make_frame(dev, selected["candidate"]["profile"], lib)
        names = list(final.named_steps["preprocess"].get_feature_names_out())
        explain = {"method": "tree_shap" if selected["candidate"]["algorithm"] == "xgboost" else "linear_shap",
                   "background": [float(x) for x in shap.background(final, frame)],
                   "columns": shap.column_groups(names, spec.FEATURES)}
        importance = shap.global_importance(shap.contributions(final, frame, explain), spec.FEATURE_LABELS)
        recent = [r["target"] for r in dev if r["event_date"] >= HERD_RATE_FROM]
        herd_rate = {"value": float(np.mean(recent)) if recent else float(np.mean([r["target"] for r in dev])),
                     "n": len(recent), "from": HERD_RATE_FROM, "to": dev[-1]["event_date"],
                     "definition": "share_of_services_with_recorded_pregnant_ultrasound"}
        sel = selected["pooled"]
        gate = {"beats_herd_rate_log_loss": sel["log_loss"] < herd_baseline["pooled"]["log_loss"],
                "beats_herd_rate_brier": sel["brier"] < herd_baseline["pooled"]["brier"],
                "roc_auc_above_0_5": (sel["roc_auc"] or 0) > 0.5}
        serving = all(gate.values())
        retrospective = None
        if evaluate_reused_holdout:
            # This happens only after the selected candidate is written/locked.
            full, _, _ = build_conception_dataset(package, as_of, feature_builder=builder)
            old, _, _ = build_conception_dataset(package, as_of)
            old = {r["record_id"]: r for r in old}
            test = [r for r in full if r["event_date"] >= DEVELOPMENT_END.isoformat()]
            for row in test:
                row["legacy_features"] = old[row["record_id"]]["features"]
            baseline = pipeline(CANDIDATES[0], lib)
            with lib["threadpool_limits"](limits=2):
                baseline.fit(make_frame(dev, "v1", lib), [r["target"] for r in dev])
                score = final.predict_proba(make_frame(test, selected["candidate"]["profile"], lib))[:, 1]
                base = baseline.predict_proba(make_frame(test, "v1", lib))[:, 1]
            y = [r["target"] for r in test]
            seen = {r["animal_id"] for r in dev}
            unseen = np.asarray([r["animal_id"] not in seen for r in test])
            retrospective = {"status": "reused_historical_diagnostic_not_independent_test", "model": metrics(y, score, lib),
                             "v1_reference": metrics(y, base, lib), "calibration": calibration(y, score, lib),
                             "herd_rate": metrics(y, [herd_rate["value"]] * len(y), lib),
                             "unseen_animals": metrics(np.asarray(y)[unseen], score[unseen], lib) if unseen.any() else None}
            with (temporary / "reused_2026_predictions.jsonl").open("w", encoding="utf-8") as stream:
                for r, p, b in zip(test, score, base):
                    stream.write(json.dumps({"record_id": r["record_id"], "target": r["target"], "score": float(p), "v1_reference": float(b)}) + "\n")
        versions = {"xgboost": xgboost_version(), "scikit-learn": lib["sklearn"].__version__, "numpy": np.__version__, "pandas": lib["pd"].__version__,
                    "scipy": lib["scipy"].__version__, "joblib": lib["joblib"].__version__, "threadpoolctl": lib["threadpoolctl"].__version__}
        identity = json.dumps({"plan": plan, "selected": selected["candidate"], "versions": versions}, sort_keys=True)
        model_version = "conception-v2-" + hashlib.sha256(identity.encode()).hexdigest()[:12]
        reference = {f: (float(frame[f].median()) if frame[f].notna().any() else None) for f in spec.NUMERIC_FEATURES}
        reference.update({f: str(frame[f].mode().iloc[0]) for f in spec.CATEGORICAL_FEATURES})
        report = {"version": VERSION, "model_version": model_version, "selected": selected["candidate"],
                  "created_at": datetime.now(timezone.utc).isoformat(), "source_sha256": data_report["source_sha256"],
                  "development_as_of": "2025-12-31", "diagnostic_as_of": as_of.isoformat() if evaluate_reused_holdout else None,
                  "feature_audit_pre_2026": feature_audit(dev, aliases), "final_fit": split_summary(dev),
                  "selection_plan": plan, "selection": locked_selection, "development_candidates": results,
                  "selected_development": selected, "historical_2026_diagnostic": retrospective,
                  "features_version": spec.FEATURES_VERSION,
                  "feature_schema": {"numeric": list(spec.NUMERIC_FEATURES), "categorical": list(spec.CATEGORICAL_FEATURES)},
                  "explanation_method": explain["method"], "global_importance": importance,
                  "herd_baseline_development": herd_baseline, "herd_rate": herd_rate,
                  "calibration_development": calibration([r["target"] for r in oof[selected["candidate"]["id"]]],
                                                         [r["score"] for r in oof[selected["candidate"]["id"]]], lib),
                  "serving_gate": gate, "ready_for_live_predictions": serving,
                  "serving_mode": "decision_support_hint" if serving else "disabled",
                  "independent_validation_available": False,
                  "versions": versions, "requires_review": ["new_prospective_records_required", "source_availability_dates_are_proxies",
                    "same_farm_only", "negative_checks_after_repeat_need_audit", "catalogue_normalization_needs_confirmation",
                    "observational_bull_associations_not_causal"]}
        bundle = {"pipeline": final, "metadata": report, "bull_aliases": aliases, "reference_features": reference, "explain": explain}
        lib["joblib"].dump(bundle, temporary / "model.joblib", compress=3)
        report["model_sha256"] = hashlib.sha256((temporary / "model.joblib").read_bytes()).hexdigest()
        (temporary / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")
        (temporary / "metrics.json").write_text(json.dumps(summary(report), ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")
        (temporary / "requirements-training.txt").write_text("\n".join(f"{k}=={v}" for k, v in versions.items() if v) + "\n", encoding="utf-8")
        with (temporary / "development_oof.jsonl").open("w", encoding="utf-8") as stream:
            for name, entries in oof.items():
                for row in entries:
                    stream.write(json.dumps({"candidate": name, **row}) + "\n")
        temporary.rename(output)
        return report
    finally:
        if temporary.exists():
            if temporary.parent != output.parent or not temporary.name.startswith(".conception-v2-"):
                raise RuntimeError("Небезопасный временный каталог")
            shutil.rmtree(temporary)


def load_candidate(directory):
    """Trusted local joblib only; checksum is integrity checking, not authentication."""
    directory = Path(directory)
    report = json.loads((directory / "report.json").read_text(encoding="utf-8"))
    if report["version"] not in SUPPORTED_VERSIONS or hashlib.sha256((directory / "model.joblib").read_bytes()).hexdigest() != report["model_sha256"]:
        raise ValueError("Версия или контрольная сумма модели не совпадает")
    bundle = libraries()["joblib"].load(directory / "model.joblib")
    metadata = bundle["metadata"]
    spec = specification(metadata["selected"]["profile"])
    if (metadata["model_version"] != report["model_version"] or metadata["features_version"] != spec.FEATURES_VERSION
            or metadata["feature_schema"] != {"numeric": list(spec.NUMERIC_FEATURES), "categorical": list(spec.CATEGORICAL_FEATURES)}):
        raise ValueError("Контракт признаков не соответствует модели")
    return bundle


def predict_history(bundle, animal, plan, history, unknown=(), display=None):
    """Build identical pre-service features and explain the prediction.

    ``unknown`` lists planned-service inputs (bull, sexed, heat_detection, technician)
    the caller did not supply; they are set to the training average, not to a category.
    """
    profile = bundle["metadata"]["selected"]["profile"]
    builder = v1.build_conception_features if profile == "v1" else partial(v2.build_features, aliases=bundle["bull_aliases"])
    features, evidence = builder(animal, plan, history)
    return predict_features(bundle, features, plan["event_date"], unknown, display), evidence


def predict_features(bundle, features, event_date, unknown=(), display=None):
    import math
    metadata = bundle["metadata"]
    profile = metadata["selected"]["profile"]
    spec = specification(profile)
    if date.fromisoformat(event_date) < DEVELOPMENT_END or set(features) != set(spec.FEATURES):
        raise ValueError("Дата или контракт признаков не соответствуют модели")
    if set(unknown) - set(shap.PLAN_FIELDS):
        raise ValueError("Неизвестными могут быть только параметры планируемого осеменения")
    for field in spec.NUMERIC_FEATURES:
        value = features[field]
        if value is not None and (isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value)):
            raise ValueError("Некорректный числовой признак")
    if any(not isinstance(features[f], str) or not features[f] for f in spec.CATEGORICAL_FEATURES):
        raise ValueError("Некорректный категориальный признак")
    # A planned bull/technician never seen in training says nothing to the model: average it out.
    known = known_categories(bundle)
    unknown = sorted(set(unknown) | {f for f in shap.PLAN_FIELDS if f in known and features[f] not in known[f]})
    key = "legacy_features" if profile == "v1" else "features"
    lib = libraries()
    with lib["threadpool_limits"](limits=2):
        frame = make_frame([{key: features}], profile, lib)
        base, phis = shap.contributions(bundle["pipeline"], frame, bundle["explain"], unknown)[0]
    score, _, pp = shap.to_pp(base, phis)
    return {"score": float(score), "herd_avg": float(metadata["herd_rate"]["value"]),
            "factors": shap.factors(pp, features, event_date, display, unknown),
            "model": "conception", "model_version": metadata["model_version"],
            "computed_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "explanation_method": metadata["explanation_method"], "unknown_inputs": unknown,
            "ready_for_live_predictions": bool(metadata["ready_for_live_predictions"])}


def known_categories(bundle):
    preprocess = bundle["pipeline"].named_steps["preprocess"]
    encoder, columns = next((t, c) for name, t, c in preprocess.transformers_ if name == "categorical")
    return {field: set(map(str, cats)) for field, cats in zip(columns, encoder.categories_)}


def xgboost_version():
    try:
        import xgboost
        return xgboost.__version__
    except ImportError:
        return None


def summary(report):
    """Compact, versioned metrics for GET /ml/models and docs/ML.md."""
    selected = report["selected_development"]
    reference = next(r for r in report["development_candidates"] if r["candidate"]["id"] == "v1_reference")
    return {"model": "conception", "model_version": report["model_version"], "trained_at": report["created_at"],
            "algorithm": report["selected"]["algorithm"], "candidate": report["selected"]["id"],
            "target": "УЗИ «стельная» после осеменения (21–90 дней)",
            "training": {"n": report["final_fit"]["n"], "animals": report["final_fit"]["animals"],
                         "dates": report["final_fit"]["dates"]},
            "validation": "rolling_time_folds_2024H1_2025H2",
            "development": {"model": selected["pooled"], "logistic_v1": reference["pooled"],
                            "herd_rate": report["herd_baseline_development"]["pooled"]},
            "candidates": [{"id": r["candidate"]["id"], "algorithm": r["candidate"]["algorithm"],
                            "log_loss": r["pooled"]["log_loss"], "roc_auc": r["pooled"]["roc_auc"],
                            "brier": r["pooled"]["brier"], "selection_checks": r.get("selection_checks")}
                           for r in report["development_candidates"]],
            "historical_2026": report["historical_2026_diagnostic"], "calibration": report["calibration_development"],
            "herd_rate": report["herd_rate"], "global_importance": report["global_importance"],
            "explanation_method": report["explanation_method"], "serving_gate": report["serving_gate"],
            "ready_for_live_predictions": report["ready_for_live_predictions"],
            "independent_validation_available": False, "requires_review": report["requires_review"]}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--package", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--as-of", type=date.fromisoformat, required=True)
    parser.add_argument("--evaluate-reused-holdout", action="store_true")
    parser.add_argument("--promote", action="store_true", help="записать имя каталога в соседний файл CURRENT")
    args = parser.parse_args(argv)
    report = train(args.package, args.output, args.as_of, args.evaluate_reused_holdout)
    if args.promote:
        (args.output.resolve().parent / "CURRENT").write_text(args.output.resolve().name + "\n", encoding="utf-8")
    print(json.dumps({"model_version": report["model_version"], "selected": report["selected"],
                      "development": report["selected_development"]["pooled"], "diagnostic": report["historical_2026_diagnostic"],
                      "ready_for_live_predictions": report["ready_for_live_predictions"]}, ensure_ascii=False))


if __name__ == "__main__":
    main()
