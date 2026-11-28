"""Reproducible offline conception experiment. Never enables a production API."""

import argparse
from collections import Counter
from datetime import date, datetime, timezone
import hashlib
import json
from pathlib import Path
import shutil
import tempfile

from ..features.build import CATEGORICAL_FEATURES, FEATURES, FEATURES_VERSION, FEATURE_LABELS, NUMERIC_FEATURES
from ..features.dataset import build_conception_dataset

TRAINING_VERSION = "1.0.0"
SEED = 42


def libraries():
    try:
        import joblib
        import numpy as np
        import pandas as pd
        import sklearn
        import scipy
        import threadpoolctl
        from sklearn.compose import ColumnTransformer
        from sklearn.ensemble import HistGradientBoostingClassifier
        from sklearn.impute import SimpleImputer
        from sklearn.linear_model import LogisticRegression
        from sklearn.metrics import average_precision_score, log_loss, roc_auc_score
        from sklearn.pipeline import Pipeline
        from sklearn.preprocessing import OneHotEncoder, StandardScaler
        from threadpoolctl import threadpool_limits
    except ImportError as error:
        raise RuntimeError('Установите зависимости: python -m pip install -e "./ml[training]"') from error
    return locals()


def frame(rows, lib):
    values = [row["features"] for row in rows]
    result = lib["pd"].DataFrame(values, columns=FEATURES)
    for field in NUMERIC_FEATURES:
        result[field] = result[field].astype(float)
    return result


def make_pipeline(lib, candidate):
    numeric = lib["Pipeline"]([
        ("impute", lib["SimpleImputer"](strategy="median", add_indicator=True, keep_empty_features=True)),
        ("scale", lib["StandardScaler"]()),
    ])
    preprocess = lib["ColumnTransformer"]([
        ("numeric", numeric, list(NUMERIC_FEATURES)),
        ("category", lib["OneHotEncoder"](handle_unknown="ignore", min_frequency=10, sparse_output=False), list(CATEGORICAL_FEATURES)),
    ])
    if candidate["kind"] == "logistic":
        model = lib["LogisticRegression"](C=candidate["C"], max_iter=1500, random_state=SEED)
    else:
        model = lib["HistGradientBoostingClassifier"](
            learning_rate=0.05, max_iter=150, max_leaf_nodes=15, max_depth=3,
            min_samples_leaf=30, l2_regularization=10, early_stopping=False, random_state=SEED)
    return lib["Pipeline"]([("preprocess", preprocess), ("model", model)])


def partition(rows, train_before, test_from):
    if train_before >= test_from:
        raise ValueError("Граница обучения должна быть раньше тестового периода")
    train, validation, test, purged = [], [], [], []
    for row in rows:
        day, label = date.fromisoformat(row["event_date"]), date.fromisoformat(row["label_available_on"])
        if day < train_before:
            (train if label < train_before else purged).append(row)
        elif day < test_from:
            (validation if label < test_from else purged).append(row)
        else:
            test.append(row)
    return train, validation, test, purged


def metrics(y, scores, lib):
    np = lib["np"]
    y, scores = np.asarray(y), np.asarray(scores)
    return {
        "n": len(y), "positive_rate": float(np.mean(y)), "mean_prediction": float(np.mean(scores)),
        "roc_auc": float(lib["roc_auc_score"](y, scores)) if len(set(y)) == 2 else None,
        "average_precision": float(lib["average_precision_score"](y, scores)) if 1 in y else None,
        "brier": float(np.mean((scores - y) ** 2)),
        "log_loss": float(lib["log_loss"](y, np.clip(scores, 1e-8, 1 - 1e-8), labels=[0, 1])),
    }


def calibration(y, scores, lib):
    np = lib["np"]
    y, scores = np.asarray(y), np.asarray(scores)
    result = []
    for index in range(10):
        selected = (scores >= index / 10) & ((scores < (index + 1) / 10) if index < 9 else (scores <= 1))
        count = int(np.sum(selected))
        result.append({"from": index / 10, "to": (index + 1) / 10, "n": count,
                       "mean_prediction": float(np.mean(scores[selected])) if count else None,
                       "observed_rate": float(np.mean(y[selected])) if count else None})
    return result


def animal_bootstrap(rows, y, scores, baseline, lib, repeats=200):
    np = lib["np"]
    groups = {}
    for i, row in enumerate(rows):
        groups.setdefault(row["animal_id"], []).append(i)
    keys = sorted(groups)
    rng = np.random.default_rng(SEED)
    aucs, gains = [], []
    y, scores = np.asarray(y), np.asarray(scores)
    for _ in range(repeats):
        chosen = rng.choice(len(keys), size=len(keys), replace=True)
        indices = [i for g in chosen for i in groups[keys[g]]]
        actual, predicted = y[indices], scores[indices]
        if len(set(actual)) == 2:
            aucs.append(float(lib["roc_auc_score"](actual, predicted)))
        gains.append(float(np.mean((baseline - actual) ** 2 - (predicted - actual) ** 2)))
    interval = lambda values: [float(v) for v in np.percentile(values, [2.5, 97.5])] if values else None
    return {"method": "animal_cluster_bootstrap", "repeats": repeats,
            "roc_auc_95ci": interval(aucs), "brier_improvement_over_constant_95ci": interval(gains)}


def split_summary(rows):
    return {"n": len(rows), "animals": len({r["animal_id"] for r in rows}),
            "dates": [min(r["event_date"] for r in rows), max(r["event_date"] for r in rows)] if rows else None,
            "latest_label": max((r["label_available_on"] for r in rows), default=None),
            "classes": dict(Counter(str(r["target"]) for r in rows))}


def train(package, output, as_of, train_before=date(2025, 1, 1), test_from=date(2026, 1, 1)):
    lib = libraries()
    np = lib["np"]
    package, output = Path(package).resolve(), Path(output).resolve()
    if output.exists() or output == package or package in output.parents or output in package.parents:
        raise ValueError("Выходной каталог должен быть новым и отдельно от исходного пакета")
    rows, data_report, excluded = build_conception_dataset(package, as_of)
    training, validation, testing, purged = partition(rows, train_before, test_from)
    for name, split in (("train", training), ("validation", validation), ("test", testing)):
        if len(split) < 100 or min(Counter(r["target"] for r in split).values(), default=0) < 20 or len({r["target"] for r in split}) < 2:
            raise ValueError(f"Недостаточно примеров обоих классов в {name}")
    # No test results are used to select a model or its hyperparameters.
    candidates = [{"kind": "logistic", "C": value} for value in (0.05, 0.5, 5.0)] + [{"kind": "hist_gradient_boosting"}]
    x_train, x_validation = frame(training, lib), frame(validation, lib)
    y_train = [r["target"] for r in training]
    y_validation = [r["target"] for r in validation]
    validation_results = []
    with lib["threadpool_limits"](limits=2):
        for candidate in candidates:
            pipeline = make_pipeline(lib, candidate)
            pipeline.fit(x_train, y_train)
            score = pipeline.predict_proba(x_validation)[:, 1]
            validation_results.append({"candidate": candidate, "metrics": metrics(y_validation, score, lib)})
        selected = min(validation_results, key=lambda r: (r["metrics"]["log_loss"], r["metrics"]["brier"]))["candidate"]
        # Refit on all labels available before the test boundary, including the
        # training/validation embargo rows whose labels became available by then.
        fit_rows = [r for r in rows if r["event_date"] < test_from.isoformat() and r["label_available_on"] < test_from.isoformat()]
        x_fit, x_test = frame(fit_rows, lib), frame(testing, lib)
        y_fit, y_test = [r["target"] for r in fit_rows], [r["target"] for r in testing]
        final_model = make_pipeline(lib, selected)
        final_model.fit(x_fit, y_fit)
        predictions = final_model.predict_proba(x_test)[:, 1]
    baseline = float(np.mean(y_fit))
    test_metrics = metrics(y_test, predictions, lib)
    baseline_metrics = metrics(y_test, np.full(len(testing), baseline), lib)
    intervals = animal_bootstrap(testing, y_test, predictions, baseline, lib)
    seen = {r["animal_id"] for r in fit_rows}
    unseen_indices = [i for i, r in enumerate(testing) if r["animal_id"] not in seen]
    unseen = metrics(np.asarray(y_test)[unseen_indices], predictions[unseen_indices], lib) if unseen_indices else None
    references = {}
    for field in NUMERIC_FEATURES:
        values = x_fit[field].dropna()
        references[field] = float(values.median()) if len(values) else None
    for field in CATEGORICAL_FEATURES:
        references[field] = str(x_fit[field].mode().iloc[0])
    versions = {"python": __import__("platform").python_version(), "numpy": np.__version__,
                "pandas": lib["pd"].__version__, "scikit-learn": lib["sklearn"].__version__,
                "joblib": lib["joblib"].__version__, "scipy": lib["scipy"].__version__,
                "threadpoolctl": lib["threadpoolctl"].__version__}
    package_root = Path(__file__).resolve().parents[1]
    code_hashes = {name: hashlib.sha256((package_root / name).read_bytes()).hexdigest()
                   for name in ("features/build.py", "features/dataset.py", "models/conception.py")}
    identity = {"training_version": TRAINING_VERSION, "features_version": FEATURES_VERSION,
                "source_sha256": data_report["source_sha256"], "as_of": as_of.isoformat(),
                "train_before": train_before.isoformat(), "test_from": test_from.isoformat(), "selected": selected, "seed": SEED,
                "code_sha256": code_hashes, "versions": versions}
    version = "conception-" + hashlib.sha256(json.dumps(identity, sort_keys=True).encode()).hexdigest()[:12]
    technical_gate = (test_metrics["roc_auc"] >= 0.60 and test_metrics["log_loss"] < baseline_metrics["log_loss"]
                      and intervals["brier_improvement_over_constant_95ci"][0] > 0)
    report = {
        **identity, "model_version": version, "created_at": datetime.now(timezone.utc).isoformat(),
        "data": data_report, "features": {"numeric": NUMERIC_FEATURES, "categorical": CATEGORICAL_FEATURES},
        "split": {"strategy": "chronological_with_label_availability_embargo",
                  "train": split_summary(training), "validation": split_summary(validation), "test": split_summary(testing),
                  "purged_during_selection": len(purged), "final_fit": split_summary(fit_rows),
                  "test_animals_seen_in_fit": len({r["animal_id"] for r in testing} & seen)},
        "validation_candidates": validation_results,
        "validation_constant": metrics(y_validation, np.full(len(validation), np.mean(y_train)), lib),
        "test": {"model": test_metrics, "constant_baseline": baseline_metrics, "uncertainty": intervals,
                 "calibration_bins": calibration(y_test, predictions, lib), "unseen_animals": unseen},
        "quality_gate": {"passed": bool(technical_gate), "criteria": "AUC>=0.60, lower log-loss than constant, cluster-bootstrap Brier gain lower bound>0"},
        "ready_for_live_predictions": False,
        "requires_review": ["source_event_and_check_dates_are_availability_proxies",
                            "negative_checks_recorded_after_repeat_service_need_source_audit",
                            "single_farm_retrospective_ultrasound_labels_not_live_birth",
                            "requires_prospective_validation_and_api_feature_contract",
                            "bull_and_technician_effects_observational_not_causal"],
        "explanations": "non_additive_single_feature_probability_contrasts_against_fit_median_mode_not_SHAP_not_causal",
    }
    bundle = {"pipeline": final_model, "reference_features": references, "metadata": report}
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary = Path(tempfile.mkdtemp(prefix=".conception-", dir=output.parent))
    try:
        model_path = temporary / "model.joblib"
        lib["joblib"].dump(bundle, model_path, compress=3)
        report["model_sha256"] = hashlib.sha256(model_path.read_bytes()).hexdigest()
        for name, values in (("dataset.jsonl", rows), ("excluded.jsonl", excluded),
                             ("test_predictions.jsonl", [{"record_id": r["record_id"], "animal_id": r["animal_id"],
                                "event_date": r["event_date"], "target": r["target"], "score": float(score)}
                                for r, score in zip(testing, predictions)])):
            with (temporary / name).open("w", encoding="utf-8", newline="\n") as stream:
                for row in values:
                    stream.write(json.dumps(row, ensure_ascii=False, allow_nan=False) + "\n")
        (temporary / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")
        (temporary / "requirements-training.txt").write_text("\n".join(f"{name}=={version}" for name, version in report["versions"].items() if name != "python") + "\n", encoding="utf-8")
        temporary.rename(output)
    finally:
        if temporary.exists():
            if temporary.parent != output.parent or not temporary.name.startswith(".conception-"):
                raise RuntimeError("Небезопасный временный каталог")
            shutil.rmtree(temporary)
    return report


def load_candidate(directory):
    """Load only artifacts produced locally/trusted by the team; joblib is executable."""
    directory = Path(directory)
    report = json.loads((directory / "report.json").read_text(encoding="utf-8"))
    raw = (directory / "model.joblib").read_bytes()
    if report["training_version"] != TRAINING_VERSION or hashlib.sha256(raw).hexdigest() != report["model_sha256"]:
        raise ValueError("Версия или контрольная сумма модели не совпадает")
    bundle = libraries()["joblib"].load(directory / "model.joblib")
    if bundle["metadata"]["model_version"] != report["model_version"] or bundle["metadata"]["features_version"] != FEATURES_VERSION:
        raise ValueError("Метаданные артефакта не соответствуют отчёту")
    return bundle


def predict_candidate(bundle, features, event_date):
    """Offline adapter for later integration, without inventing a herd comparator."""
    import math
    lib = libraries()
    if date.fromisoformat(event_date) < date.fromisoformat(bundle["metadata"]["test_from"]):
        raise ValueError("Модель обучена на данных, недоступных к этой дате")
    if set(features) != set(FEATURES):
        raise ValueError("Нужен полный контракт признаков")
    for field in NUMERIC_FEATURES:
        value = features[field]
        if value is not None and (isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value)):
            raise ValueError("Некорректный числовой признак")
    if any(not isinstance(features[field], str) or not features[field] for field in CATEGORICAL_FEATURES):
        raise ValueError("Некорректный категориальный признак")
    examples = [{"features": features}]
    # One fixed reference replacement per original feature. Interactions mean
    # these contrasts do not add up; they must never be presented as SHAP values.
    for field in FEATURES:
        examples.append({"features": {**features, field: bundle["reference_features"][field]}})
    with lib["threadpool_limits"](limits=2):
        scores = bundle["pipeline"].predict_proba(frame(examples, lib))[:, 1]
    factors = [{"text": FEATURE_LABELS[field] + ": сравнение с типичным профилем",
                "delta_pp": float((scores[0] - scores[i + 1]) * 100)} for i, field in enumerate(FEATURES)]
    factors.sort(key=lambda factor: abs(factor["delta_pp"]), reverse=True)
    return {"score": float(scores[0]), "factors": factors[:3], "model": "conception",
            "model_version": bundle["metadata"]["model_version"],
            "computed_at": datetime.now(timezone.utc).isoformat(),
            "explanation_method": "single_feature_reference_contrasts_not_SHAP",
            "ready_for_live_predictions": False}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--package", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--as-of", type=date.fromisoformat, required=True)
    parser.add_argument("--train-before", type=date.fromisoformat, default=date(2025, 1, 1))
    parser.add_argument("--test-from", type=date.fromisoformat, default=date(2026, 1, 1))
    args = parser.parse_args(argv)
    report = train(args.package, args.output, args.as_of, args.train_before, args.test_from)
    print(json.dumps({"model_version": report["model_version"], "examples": report["data"]["examples"],
                      "selected": report["selected"], "test": report["test"]["model"],
                      "quality_gate": report["quality_gate"], "ready_for_live_predictions": False}, ensure_ascii=False))


if __name__ == "__main__":
    main()
