"""Synthetic dates and measurements; no customer data or clinical prescriptions."""

from dataclasses import replace
from datetime import date, datetime, timedelta
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from boviid_ml.rules import (CalvingEvent, InseminationEvent, MilkObservation, ProcedureSchedule,
                             ReproductionPolicy, SccPolicy, evaluate_calendar,
                             evaluate_reproduction, evaluate_scc)
from boviid_ml.rules.attention_report import build_attention_report, policy_from_file
from boviid_ml.importer.pipeline import build_package
from .test_pipeline import make_workbook, load_jsonl


def day(value):
    return date.fromisoformat(value)


TODAY = day("2026-10-29")


def milk(rid, when, scc=300, dim=30, **kwargs):
    return MilkObservation(rid, "a1", day(when), scc, dim, **kwargs)


def attempt(rid, when, checked=None, result=None, **kwargs):
    return InseminationEvent(rid, "a1", day(when), day(checked) if checked else None, result, **kwargs)


class SccTests(unittest.TestCase):
    def rows(self):
        return [milk("m1", "2026-09-15", 250, 30), milk("m2", "2026-10-15", 300, 60)]

    def test_consecutive_elevated_counts_are_attention_not_diagnosis(self):
        result = evaluate_scc("a1", self.rows(), TODAY)
        self.assertEqual(result.state, "attention")
        self.assertTrue(result.details["rising"])
        self.assertFalse(result.details["is_diagnosis"])
        self.assertEqual(result.evidence_ids, ("m1", "m2"))

    def test_stable_high_counts_also_raise_attention(self):
        rows = self.rows()
        rows[1] = replace(rows[1], scc_k=250)
        result = evaluate_scc("a1", rows, TODAY)
        self.assertEqual(result.state, "attention")
        self.assertFalse(result.details["rising"])

    def test_new_jump_above_threshold_is_distinct_from_persistent_pattern(self):
        rows = self.rows()
        rows[0] = replace(rows[0], scc_k=100)
        result = evaluate_scc("a1", rows, TODAY)
        self.assertEqual(result.state, "attention")
        self.assertEqual(result.reason_codes, ("new_scc_elevation",))
        self.assertFalse(result.details["persistent_pattern_confirmed"])
        self.assertTrue(result.details["rising"])

    def test_threshold_is_strict_and_latest_low_breaks_pattern(self):
        for value in (200, 100):
            rows = self.rows()
            rows[-1] = replace(rows[-1], scc_k=value)
            self.assertEqual(evaluate_scc("a1", rows, TODAY).state, "no_signal")

    def test_missing_latest_and_intermediate_measurements_are_not_skipped(self):
        rows = [milk("m0", "2026-08-15", 250, 1), *self.rows()]
        for index in (1, 2):
            changed = list(rows)
            changed[index] = replace(changed[index], scc_k=None)
            result = evaluate_scc("a1", changed, TODAY)
            self.assertFalse(result.details["persistent_pattern_confirmed"])
            self.assertEqual(result.state, "attention" if index == 1 else "insufficient_data")
            if index == 1:
                self.assertIn("single_elevated_scc_recheck", result.reason_codes)

    def test_old_and_widely_separated_tests_do_not_make_current_alerts(self):
        self.assertEqual(evaluate_scc("a1", self.rows(), day("2026-12-01")).state, "insufficient_data")
        rows = [milk("m1", "2026-06-15", 300, 1), milk("m2", "2026-10-15", 300, 121)]
        self.assertIn("gap_between_tests_too_large", evaluate_scc("a1", rows, TODAY).reason_codes)

    def test_new_lactation_and_counter_reset_break_sequence(self):
        rows = self.rows()
        rows[-1] = replace(rows[-1], days_in_milk=2)
        self.assertIn("lactation_counter_reset", evaluate_scc("a1", rows, TODAY).reason_codes)
        calving = CalvingEvent("c1", "a1", day("2026-10-01"))
        result = evaluate_scc("a1", self.rows(), TODAY, calvings=[calving])
        self.assertIn("single_elevated_scc_recheck", result.reason_codes)
        self.assertFalse(result.details["persistent_pattern_confirmed"])

    def test_missing_lactation_context_and_duplicate_days_require_attention_to_data(self):
        rows = [replace(row, days_in_milk=None) for row in self.rows()]
        result = evaluate_scc("a1", rows, TODAY)
        self.assertIn("single_elevated_scc_recheck", result.reason_codes)
        self.assertFalse(result.details["persistent_pattern_confirmed"])
        calving = CalvingEvent("c1", "a1", day("2026-08-01"))
        self.assertEqual(evaluate_scc("a1", rows, TODAY, calvings=[calving]).state, "attention")
        rows = self.rows()
        rows[-1] = replace(rows[-1], event_date=rows[0].event_date)
        self.assertEqual(evaluate_scc("a1", rows, TODAY).state, "review_required")

    def test_future_occurrences_and_late_lab_results_are_excluded(self):
        rows = self.rows()
        baseline = evaluate_scc("a1", rows, TODAY)
        future = milk("future", "2026-11-15", 10, 90)
        late = milk("late", "2026-10-20", 10, 65, available_on=day("2026-11-01"))
        self.assertEqual(evaluate_scc("a1", rows + [future, late], TODAY), baseline)

    def test_invalid_policy_values_and_counts_fail_explicitly(self):
        for policy in (SccPolicy(threshold_k=float("nan")), SccPolicy(consecutive=1), SccPolicy(max_gap_days=0)):
            with self.assertRaises(ValueError):
                evaluate_scc("a1", self.rows(), TODAY, policy)
        with self.assertRaises(ValueError):
            evaluate_scc("a1", [milk("m", "2026-10-15", -1)], TODAY)


class ReproductionTests(unittest.TestCase):
    def failed(self):
        return [attempt("i1", "2026-06-01", "2026-07-01", "open"),
                attempt("i2", "2026-07-10", "2026-08-10", "open"),
                attempt("i3", "2026-08-20", "2026-09-20", "open")]

    def test_three_confirmed_failures_trigger_follow_up(self):
        result = evaluate_reproduction("a1", self.failed(), [], TODAY)
        self.assertEqual(result["repeat_breeders"].state, "attention")
        self.assertEqual(result["repeat_breeders"].details["confirmed_open_streak"], 3)

    def test_unconfirmed_new_attempt_breaks_current_failure_streak(self):
        result = evaluate_reproduction("a1", self.failed() + [attempt("i4", "2026-10-01")], [], TODAY)
        self.assertEqual(result["repeat_breeders"].details["confirmed_open_streak"], 0)
        self.assertEqual(result["repeat_breeders"].state, "no_signal")

    def test_future_ultrasound_and_late_result_availability_do_not_leak(self):
        future = attempt("i", "2026-09-01", "2026-11-01", "pregnant")
        pending = evaluate_reproduction("a1", [future], [], TODAY)
        self.assertEqual(pending["pregnancy_check"].state, "attention")
        self.assertEqual(pending["expected_calving"].state, "no_signal")
        late = replace(future, check_date=day("2026-10-01"), check_available_on=day("2026-11-01"))
        self.assertEqual(evaluate_reproduction("a1", [late], [], TODAY), pending)
        unknown_future = replace(future, check_result="unavailable-future-value")
        self.assertEqual(evaluate_reproduction("a1", [unknown_future], [], TODAY), pending)

    def test_future_attempt_and_future_calving_do_not_change_history(self):
        rows = self.failed()
        baseline = evaluate_reproduction("a1", rows, [], TODAY)
        result = evaluate_reproduction("a1", rows + [attempt("i4", "2026-11-01")],
                                       [CalvingEvent("future", "a1", day("2026-11-02"))], TODAY)
        self.assertEqual(result, baseline)

    def test_actual_calving_resets_attempt_history(self):
        calving = CalvingEvent("c1", "a1", day("2026-08-01"))
        result = evaluate_reproduction("a1", self.failed(), [calving], TODAY)
        self.assertEqual(result["repeat_breeders"].details["confirmed_open_streak"], 1)
        self.assertIn("c1", result["repeat_breeders"].evidence_ids)

    def test_confirmed_pregnancy_produces_planning_date(self):
        row = attempt("i1", "2026-01-22", "2026-03-01", "pregnant")
        result = evaluate_reproduction("a1", [row], [], TODAY)["expected_calving"]
        self.assertEqual(result.state, "attention")
        self.assertEqual(result.details["expected_date"], "2026-10-29")
        self.assertTrue(result.details["planning_estimate"])

    def test_stale_pregnancy_never_becomes_automatically_open(self):
        row = attempt("i1", "2025-01-01", "2025-02-01", "pregnant")
        result = evaluate_reproduction("a1", [row], [], TODAY)
        self.assertEqual(result["expected_calving"].state, "review_required")
        self.assertEqual(result["repeat_breeders"].details["latest_result"], "pregnant")

    def test_pregnancy_then_new_insemination_is_a_history_conflict(self):
        rows = [attempt("i1", "2026-01-01", "2026-02-01", "pregnant"), attempt("i2", "2026-03-01")]
        self.assertTrue(all(s.state == "review_required" for s in evaluate_reproduction("a1", rows, [], TODAY).values()))

    def test_missing_check_dates_results_and_duplicate_attempts_do_not_inflate_counts(self):
        cases = [[attempt("i", "2026-01-01", result="open")],
                 [attempt("i", "2026-01-01", "2026-02-01")],
                 [attempt("i1", "2026-01-01"), attempt("i2", "2026-01-01")],
                 [attempt("i", "2026-02-01", "2026-01-01", "open")]]
        for rows in cases:
            with self.subTest(rows=rows):
                self.assertTrue(all(s.state == "review_required" for s in evaluate_reproduction("a1", rows, [], TODAY).values()))

    def test_check_window_boundaries(self):
        row = attempt("i", "2026-09-01")
        for age, state, overdue in ((29, "no_signal", False), (30, "attention", False),
                                    (40, "attention", False), (41, "attention", True)):
            signal = evaluate_reproduction("a1", [row], [], row.event_date + timedelta(days=age))["pregnancy_check"]
            self.assertEqual((signal.state, signal.details["overdue"]), (state, overdue))

    def test_wrong_subject_naive_date_types_and_invalid_configuration_fail(self):
        with self.assertRaises(ValueError):
            evaluate_reproduction("other", self.failed(), [], TODAY)
        with self.assertRaises(ValueError):
            evaluate_reproduction("a1", [], [], datetime(2026, 10, 29))
        with self.assertRaises(ValueError):
            evaluate_reproduction("a1", [], [], TODAY, ReproductionPolicy(check_from_days=41, check_to_days=40))


class CalendarTests(unittest.TestCase):
    def task(self, **kwargs):
        return replace(ProcedureSchedule("s1", "a1", "farm_protocol", day("2026-11-01"), day("2026-10-01")), **kwargs)

    def test_no_plan_does_not_create_an_overdue_vaccination(self):
        self.assertEqual(evaluate_calendar("a1", [], TODAY), [])

    def test_due_overdue_and_outside_window(self):
        for due, state, overdue in (("2026-11-01", "attention", False), ("2026-10-01", "attention", True),
                                    ("2026-12-01", "no_signal", False), ("2026-10-29", "attention", False)):
            signal = evaluate_calendar("a1", [self.task(due_on=day(due))], TODAY)[0]
            self.assertEqual((signal.state, signal.details["overdue"]), (state, overdue))

    def test_completion_and_cancellation_use_only_visible_dates(self):
        future = day("2026-11-01")
        self.assertEqual(evaluate_calendar("a1", [self.task(completed_on=future)], TODAY)[0].state, "attention")
        self.assertEqual(evaluate_calendar("a1", [self.task(cancelled_on=future)], TODAY)[0].state, "attention")
        self.assertEqual(evaluate_calendar("a1", [self.task(planned_on=future)], TODAY), [])
        completed = self.task(completed_on=day("2026-10-28"))
        self.assertEqual(evaluate_calendar("a1", [completed], TODAY)[0].state, "no_signal")
        self.assertEqual(evaluate_calendar("a1", [replace(completed, completion_available_on=future)], TODAY)[0].state, "attention")

    def test_contradictions_and_duplicate_ids_require_review_or_fail(self):
        conflict = self.task(completed_on=TODAY, cancelled_on=TODAY)
        self.assertEqual(evaluate_calendar("a1", [conflict], TODAY)[0].state, "review_required")
        with self.assertRaises(ValueError):
            evaluate_calendar("a1", [self.task(), self.task()], TODAY)
        missing = self.task(completion_available_on=TODAY)
        self.assertEqual(evaluate_calendar("a1", [missing], TODAY)[0].reason_codes, ("calendar_completion_date_missing",))


class ReportTests(unittest.TestCase):
    def test_rejected_recent_measurement_is_not_silently_skipped(self):
        with tempfile.TemporaryDirectory() as temp:
            root, rows = Path(temp), []
            for when, dim in (("2026-08-15", 100), ("2026-09-15", 131), ("2026-10-15", -1)):
                rows.append({"Animal ID": 101, "Test date": when, "Milk (kg)": 20, "SCC (x1000/ml)": 300, "DIM": dim})
            source = root / "source.xlsx"
            make_workbook(source, {"Контрольные дойки": rows})
            before = hashlib.sha256(source.read_bytes()).hexdigest()
            package, _, _ = build_package(source, root / "staged")
            report = build_attention_report(package, root / "report", TODAY)
            high = next(s for s in load_jsonl(root / "report/signals.jsonl") if s["rule"] == "high_scc")
            self.assertEqual(high["state"], "review_required")
            self.assertEqual(high["reason_codes"], ["unaccepted_record_in_scc_window"])
            self.assertEqual(report["inputs"]["milk_tests"], {"source_rows": 3, "usable_rows": 2, "future_rows": 0, "review_rows": 1})
            self.assertEqual(report["calendar"]["state"], "no_explicit_schedule_provided")
            self.assertEqual(hashlib.sha256(source.read_bytes()).hexdigest(), before)
            self.assertTrue(all(s["operational"] is False for s in load_jsonl(root / "report/signals.jsonl")))

    def test_report_filters_future_checks_and_accepts_explicit_schedule(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            source = root / "source.xlsx"
            make_workbook(source, {"Осеменения": [{"Дата": "2026-09-01", "Инв. №": 101, "Бык": "B001",
                              "Дата УЗИ": "2026-11-01", "Результат УЗИ": "стельная"}]})
            package, _, _ = build_package(source, root / "staged")
            subject = load_jsonl(package / "registry.jsonl")[0]["record_id"]
            plans = root / "plans.jsonl"
            plans.write_text(json.dumps({"id": "p1", "animal_id": subject, "procedure_code": "farm_test",
                                          "due_on": "2026-11-02", "planned_on": "2026-10-01"}) + "\n", encoding="utf-8")
            report = build_attention_report(package, root / "report", TODAY, schedules_path=plans)
            signals = load_jsonl(root / "report/signals.jsonl")
            self.assertEqual(next(s for s in signals if s["rule"] == "expected_calving")["state"], "no_signal")
            self.assertEqual(next(s for s in signals if s["rule"] == "procedure_calendar")["state"], "attention")
            self.assertEqual(report["calendar"]["provided_schedules"], 1)
            with self.assertRaises(ValueError):
                build_attention_report(package, root / "report", TODAY)

    def test_invalid_config_and_unknown_schedule_subject_are_not_ignored(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            policy = root / "policy.json"
            policy.write_text('{"typo": 1}', encoding="utf-8")
            with self.assertRaises(ValueError):
                policy_from_file(policy)
            source = root / "source.xlsx"
            make_workbook(source)
            package, _, _ = build_package(source, root / "staged")
            plan = root / "plans.jsonl"
            plan.write_text('{"id":"x","animal_id":"missing","procedure_code":"test",'
                            '"due_on":"2026-11-01","planned_on":"2026-10-01"}\n', encoding="utf-8")
            with self.assertRaises(ValueError):
                build_attention_report(package, root / "report", TODAY, schedules_path=plan)
            self.assertFalse((root / "report").exists())


if __name__ == "__main__":
    unittest.main()
