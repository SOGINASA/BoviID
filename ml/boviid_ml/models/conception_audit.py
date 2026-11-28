"""Paired, animal-cluster uncertainty for development comparisons, not a new test."""

import argparse
from datetime import date
import hashlib
import json
from pathlib import Path

from ..features.dataset import build_conception_dataset
from .conception import libraries, SEED


def paired_intervals(rows, repeats=500):
    np = libraries()["np"]
    if not rows or repeats < 100:
        raise ValueError("Недостаточно данных или повторов для сравнения")
    groups = {}
    for index, row in enumerate(rows):
        if row["target"] not in {0, 1} or not 0 <= row["reference"] <= 1 or not 0 <= row["candidate"] <= 1:
            raise ValueError("Некорректная вероятность или метка")
        groups.setdefault(row["animal_id"], []).append(index)
    y = np.asarray([r["target"] for r in rows])
    base = np.clip([r["reference"] for r in rows], 1e-8, 1 - 1e-8)
    candidate = np.clip([r["candidate"] for r in rows], 1e-8, 1 - 1e-8)
    loss = lambda p: -y * np.log(p) - (1 - y) * np.log1p(-p)
    log_gain, brier_gain = loss(base) - loss(candidate), (base - y) ** 2 - (candidate - y) ** 2
    keys, rng = sorted(groups), np.random.default_rng(SEED)
    logs, briers = [], []
    for _ in range(repeats):
        chosen = rng.choice(len(keys), size=len(keys), replace=True)
        indices = [i for group in chosen for i in groups[keys[group]]]
        logs.append(float(log_gain[indices].mean()))
        briers.append(float(brier_gain[indices].mean()))
    interval = [float(v) for v in np.percentile(logs, [2.5, 97.5])]
    return {"n": len(rows), "animals": len(keys), "repeats": repeats,
            "mean_log_loss_gain": float(log_gain.mean()), "log_loss_gain_95ci": interval,
            "mean_brier_gain": float(brier_gain.mean()),
            "brier_gain_95ci": [float(v) for v in np.percentile(briers, [2.5, 97.5])],
            "paired_interval_excludes_zero": bool(interval[0] > 0),
            "independent_confirmation": False,
            "limitation": "conditional_development_comparison_after_selection_not_adjusted_for_model_selection"}


def audit(package, directory, output):
    directory, output = Path(directory), Path(output)
    if output.exists():
        raise ValueError("Отчёт уже существует")
    report = json.loads((directory / "report.json").read_text(encoding="utf-8"))
    lock = json.loads((directory / "locked_selection.json").read_text(encoding="utf-8"))
    if hashlib.sha256((directory / "selection_plan.json").read_bytes()).hexdigest() != lock["selection_plan_sha256"]:
        raise ValueError("План выбора изменён")
    examples, data, _ = build_conception_dataset(package, date(2025, 12, 31))
    if data["source_sha256"] != report["source_sha256"]:
        raise ValueError("Не совпадает источник")
    subjects = {r["record_id"]: r for r in examples}
    selected = report["selected"]["id"]
    buckets = {name: {} for name in {"v1_reference", selected}}
    with (directory / "development_oof.jsonl").open(encoding="utf-8") as stream:
        for line in stream:
            row = json.loads(line)
            name = row["candidate"]
            if name in buckets:
                rid = row["record_id"]
                if rid not in subjects or rid in buckets[name] or row["target"] != subjects[rid]["target"]:
                    raise ValueError("Состав валидации или метки не совпадают")
                buckets[name][rid] = row
    baseline, candidate = buckets["v1_reference"], buckets[selected]
    if set(baseline) != set(candidate):
        raise ValueError("Различаются записи сравнения")
    rows = [{"animal_id": subjects[rid]["animal_id"], "target": baseline[rid]["target"],
             "reference": baseline[rid]["score"], "candidate": candidate[rid]["score"]} for rid in sorted(baseline)]
    result = {"model_version": report["model_version"], "selected": selected,
              "development_only": True, "comparison": paired_intervals(rows)}
    output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return result


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--package", type=Path, required=True)
    parser.add_argument("--candidate", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args(argv)
    print(json.dumps(audit(args.package, args.candidate, args.output), ensure_ascii=False))


if __name__ == "__main__":
    main()
