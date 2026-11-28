"""Synthetic task workflow tests. No persistence or server is exercised."""

from dataclasses import replace
from datetime import date, datetime, timedelta
import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from boviid_ml.rules.signals import Signal
from boviid_ml.rules.tasks import (CompletionEvidence, TaskAction, apply_task_action,
                                   reconcile_tasks, task_to_dict, task_from_dict, task_view, build_work_list)
from boviid_ml.rules.milk import Administration, Clearance, Treatment, evaluate_milk
from boviid_ml.rules.attention_report import build_attention_report
from boviid_ml.rules.task_report import build_task_report
from boviid_ml.importer.pipeline import build_package
from .test_pipeline import make_workbook, load_jsonl

NOW = datetime.fromisoformat("2026-10-29T08:00:00+05:00")


def signal(rule="high_scc", **kwargs):
    base = Signal("a1", rule, "attention", "2026-10-29", ("single_elevated_scc_recheck",),
                  ("m1",), {"scc_k": [300], "is_diagnosis": False})
    return replace(base, **kwargs)


def task_from(source=None, at=NOW):
    return reconcile_tasks([], [source or signal()], at, "synthetic")[0]


def action(task, kind, **kwargs):
    return replace(TaskAction("cmd-" + str(task.version) + "-" + kind, kind, "staff-1", NOW,
                              task.version), **kwargs)


def completion(task, **kwargs):
    return replace(CompletionEvidence("result-1", task.animal_id, "milk_test", task.context_token,
                                      NOW, NOW, task.evidence_ids), **kwargs)


class ReconciliationTests(unittest.TestCase):
    def test_repeat_calculation_keeps_id_state_and_version(self):
        original = task_from()
        again = reconcile_tasks([original], [signal()], NOW, "synthetic")
        self.assertEqual(again, [original])
        self.assertIsNone(original.assignee_id)
        self.assertIsNone(original.due_on)

    def test_daily_counters_do_not_reopen_completed_work(self):
        source = signal("pregnancy_check", details={"due_to": "2026-10-30", "days_since": 30, "overdue": False})
        task = task_from(source)
        task = apply_task_action(task, action(task, "start"))
        evidence = completion(task, kind="pregnancy_check")
        task = apply_task_action(task, action(task, "complete", completion=evidence))
        tomorrow = NOW + timedelta(days=1)
        fresh = replace(source, as_of="2026-10-30", details={"due_to": "2026-10-30", "days_since": 31, "overdue": True})
        updated = reconcile_tasks([task], [fresh], tomorrow, "synthetic")[0]
        self.assertEqual(updated.status, "completed")
        self.assertEqual(updated.version, task.version)
        self.assertEqual(updated.context_token, task.context_token)

    def test_new_measurement_reopens_and_preserves_previous_completion_in_history(self):
        task = task_from()
        task = apply_task_action(task, action(task, "start"))
        task = apply_task_action(task, action(task, "complete", completion=completion(task)))
        later = NOW + timedelta(hours=1)
        fresh = signal(evidence_ids=("m2",), details={"scc_k": [400]})
        updated = reconcile_tasks([task], [fresh], later, "synthetic")[0]
        self.assertEqual(updated.id, task.id)
        self.assertEqual(updated.status, "new")
        self.assertEqual(updated.context_revision, task.context_revision + 1)
        self.assertIsNone(updated.completion)
        self.assertEqual(json.loads(updated.history[-1].payload_json)["previous_completion"]["record_id"], "result-1")

    def test_missing_or_insufficient_signal_never_completes_a_task(self):
        task = task_from()
        for fresh in ([], [signal(state="no_signal")], [signal(state="insufficient_data")]):
            updated = reconcile_tasks([task], fresh, NOW, "synthetic")[0]
            self.assertEqual(updated.status, "new")
            self.assertIsNone(updated.completion)
            self.assertNotEqual(updated.observation_state, "present")

    def test_shared_data_problem_is_one_task_with_all_affected_rules(self):
        first = signal("pregnancy_check", state="review_required", reason_codes=("registry_review_required",), evidence_ids=("registry-1",))
        second = replace(first, rule="expected_calving")
        tasks = reconcile_tasks([], [first, second], NOW, "synthetic")
        self.assertEqual(len(tasks), 1)
        self.assertEqual(tasks[0].kind, "data_review")
        self.assertEqual(tasks[0].source_rules, ("expected_calving", "pregnancy_check"))
        self.assertEqual(tasks[0].evidence_ids, ("registry-1",))

    def test_different_calendar_plans_remain_separate_tasks(self):
        first = signal("procedure_calendar", evidence_ids=("plan-1",), details={"due_on": "2026-11-01"})
        second = replace(first, evidence_ids=("plan-2",))
        tasks = reconcile_tasks([], [first, second], NOW, "synthetic")
        self.assertEqual(len(tasks), 2)
        self.assertNotEqual(tasks[0].id, tasks[1].id)
        self.assertEqual(tasks[0].due_on, date(2026, 11, 1))

    def test_local_day_after_midnight_is_not_the_previous_utc_day(self):
        local_midnight = datetime.fromisoformat("2026-10-29T00:30:00+05:00")
        self.assertEqual(task_from(at=local_midnight).created_at.date(), date(2026, 10, 28))
        with self.assertRaises(ValueError):
            reconcile_tasks([], [signal(as_of="2026-10-28")], local_midnight, "synthetic")

    def test_unknown_rules_duplicate_signals_and_mixed_namespaces_fail(self):
        with self.assertRaises(ValueError):
            reconcile_tasks([], [signal(rule="typo")], NOW, "synthetic")
        with self.assertRaises(ValueError):
            reconcile_tasks([], [signal(), signal()], NOW, "synthetic")
        with self.assertRaises(ValueError):
            reconcile_tasks([task_from()], [signal()], NOW, "other")

    def test_external_dict_mutation_does_not_change_task_context(self):
        source = signal()
        task = task_from(source)
        source.details["scc_k"].append(999)
        context = task.context
        context["signals"][0]["details"]["scc_k"].append(999)
        self.assertEqual(task.context["signals"][0]["details"]["scc_k"], [300])
        json.dumps(task_to_dict(task), ensure_ascii=False, allow_nan=False)

    def test_data_review_of_calendar_plan_tracks_that_plan_on_refresh(self):
        source = signal("procedure_calendar", state="review_required", evidence_ids=("plan-1",))
        task = task_from(source)
        fresh = replace(source, state="no_signal")
        task = reconcile_tasks([task], [fresh], NOW, "synthetic")[0]
        self.assertEqual(task.observation_state, "not_observed")
        self.assertEqual(task.status, "new")

    def test_old_snapshot_is_rejected_and_new_evidence_resets_deferral(self):
        task = task_from()
        task = apply_task_action(task, action(task, "defer", reason="Повторить позже", deferred_until=NOW + timedelta(days=1)))
        with self.assertRaises(ValueError):
            reconcile_tasks([task], [signal()], NOW - timedelta(minutes=1), "synthetic")
        updated = reconcile_tasks([task], [signal(evidence_ids=("new-test",))], NOW, "synthetic")[0]
        self.assertEqual(updated.status, "new")
        self.assertIsNone(updated.deferred_until)


class ActionTests(unittest.TestCase):
    def test_assignment_and_start_require_the_selected_executor(self):
        task = task_from()
        task = apply_task_action(task, action(task, "assign", assignee_id="vet-1"))
        with self.assertRaises(ValueError):
            apply_task_action(task, action(task, "start"))
        task = apply_task_action(task, action(task, "start", actor_id="vet-1"))
        self.assertEqual((task.status, task.assignee_id), ("in_progress", "vet-1"))

    def test_acknowledgement_is_distinct_from_start_and_completion(self):
        task = task_from()
        task = apply_task_action(task, action(task, "acknowledge", shift_id="morning"))
        self.assertEqual(task.status, "new")
        self.assertTrue(task_view(task, NOW, "morning")["acknowledged_in_shift"])
        self.assertFalse(task_view(task, NOW, "evening")["acknowledged_in_shift"])
        updated = reconcile_tasks([task], [signal(evidence_ids=("m2",))], NOW, "synthetic")[0]
        self.assertFalse(task_view(updated, NOW, "morning")["acknowledged_in_shift"])

    def test_defer_does_not_erase_the_original_deadline_or_lateness(self):
        task = task_from(signal("pregnancy_check", details={"due_to": "2026-10-28"}))
        task = apply_task_action(task, action(task, "defer", reason="Ожидается специалист", deferred_until=NOW + timedelta(hours=2)))
        self.assertEqual(task.due_on, date(2026, 10, 28))
        self.assertTrue(task_view(task, NOW)["overdue"])
        self.assertTrue(task_view(task, NOW)["deferred_now"])
        self.assertTrue(task_view(task, NOW + timedelta(hours=3))["defer_elapsed"])
        self.assertEqual(task.status, "deferred")
        self.assertEqual(build_work_list([task], NOW), [])
        self.assertEqual(len(build_work_list([task], NOW + timedelta(hours=3))), 1)
        self.assertEqual(len(build_work_list([task], NOW, include_deferred=True)), 1)

    def test_defer_and_manual_due_change_require_a_reason(self):
        task = task_from()
        with self.assertRaises(ValueError):
            apply_task_action(task, action(task, "defer", deferred_until=NOW + timedelta(days=1)))
        with self.assertRaises(ValueError):
            apply_task_action(task, action(task, "set_due", due_on=date(2026, 10, 30)))
        task = apply_task_action(task, action(task, "set_due", reason="Назначено обследование", due_on=date(2026, 10, 30)))
        task = apply_task_action(task, action(task, "set_due", reason="Перенос специалистом", due_on=date(2026, 10, 31)))
        self.assertEqual(task.initial_due_on, date(2026, 10, 30))

    def test_completion_requires_new_matching_record_and_all_sources(self):
        task = apply_task_action(task_from(), action(task_from(), "start"))
        bad_evidence = [None, completion(task, animal_id="other"), completion(task, kind="calving"),
                        completion(task, context_token="stale"), completion(task, related_source_ids=()),
                        completion(task, record_id="m1"), completion(task, occurred_at=NOW - timedelta(days=1)),
                        completion(task, recorded_at=NOW + timedelta(days=1))]
        for proof in bad_evidence:
            with self.subTest(proof=proof), self.assertRaises(ValueError):
                apply_task_action(task, action(task, "complete", completion=proof))
        done = apply_task_action(task, action(task, "complete", completion=completion(task)))
        self.assertEqual(done.status, "completed")
        self.assertEqual(done.completion.record_id, "result-1")

    def test_command_idempotency_precedes_stale_version_check(self):
        task = task_from()
        command = action(task, "start")
        updated = apply_task_action(task, command)
        self.assertEqual(apply_task_action(updated, command), updated)
        with self.assertRaises(ValueError):
            apply_task_action(updated, replace(command, actor_id="other"))
        with self.assertRaises(ValueError):
            apply_task_action(updated, action(task, "assign", id="other-command", assignee_id="other"))

    def test_reopening_requires_reason_and_preserves_completion_history(self):
        task = task_from()
        task = apply_task_action(task, action(task, "start"))
        task = apply_task_action(task, action(task, "complete", completion=completion(task)))
        with self.assertRaises(ValueError):
            apply_task_action(task, action(task, "reopen"))
        opened = apply_task_action(task, action(task, "reopen", reason="Назначена повторная проверка"))
        self.assertEqual(opened.status, "new")
        self.assertEqual(opened.context_revision, task.context_revision + 1)
        self.assertIsNone(opened.completion)
        self.assertTrue(any(e.kind == "complete" for e in opened.history))

    def test_explicit_cancel_needs_reason_and_does_not_claim_completion(self):
        task = task_from()
        with self.assertRaises(ValueError):
            apply_task_action(task, action(task, "cancel"))
        cancelled = apply_task_action(task, action(task, "cancel", reason="Сигнал разобран отдельно"))
        self.assertEqual(cancelled.status, "cancelled")
        self.assertIsNone(cancelled.completion)

    def test_json_roundtrip_preserves_commands_acknowledgements_and_completion(self):
        task = task_from()
        task = apply_task_action(task, action(task, "acknowledge", shift_id="s1"))
        task = apply_task_action(task, action(task, "start"))
        command = action(task, "complete", completion=completion(task))
        done = apply_task_action(task, command)
        payload = json.loads(json.dumps(task_to_dict(done)))
        restored = task_from_dict(payload)
        self.assertEqual(restored, done)
        self.assertEqual(apply_task_action(restored, command), done)
        self.assertEqual(payload["status"], "completed")
        payload["context"]["signals"][0]["details"]["scc_k"] = [1]
        with self.assertRaises(ValueError):
            task_from_dict(payload)

    def test_work_list_orders_deadlines_and_preserves_acknowledged_open_work(self):
        task = task_from(signal("pregnancy_check", details={"due_to": "2026-10-28"}))
        task = apply_task_action(task, action(task, "assign", assignee_id="vet-1"))
        task = apply_task_action(task, action(task, "acknowledge", shift_id="s1"))
        other = task_from(signal())
        rows = build_work_list([other, task], NOW, shift_id="s1")
        self.assertEqual(rows[0]["id"], task.id)
        self.assertTrue(rows[0]["acknowledged_in_shift"])
        self.assertEqual(len(build_work_list([task, other], NOW, assignee_id="vet-1")), 1)
        with self.assertRaises(ValueError):
            build_work_list([task, task], NOW)


class TaskReportTests(unittest.TestCase):
    def test_offline_report_has_real_source_coordinates_and_no_assigned_staff(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            source = root / "source.xlsx"
            make_workbook(source, {"Контрольные дойки": [
                {"Animal ID": 101, "Test date": "2026-10-15", "Milk (kg)": 20, "SCC (x1000/ml)": 300, "DIM": 30}]})
            package, _, _ = build_package(source, root / "stage")
            build_attention_report(package, root / "attention", NOW.date())
            metadata = build_task_report(root / "attention", root / "tasks", NOW)
            proposals = load_jsonl(root / "tasks/task_proposals.jsonl")
            self.assertEqual(metadata["totals"]["proposed_tasks"], 1)
            self.assertFalse(proposals[0]["operational"])
            task = task_from_dict(proposals[0]["task"])
            self.assertEqual(task.kind, "high_scc")
            self.assertIsNone(task.assignee_id)
            self.assertIsNone(task.due_on)
            self.assertEqual(proposals[0]["source_evidence"][0]["source"], {"sheet": "Контрольные дойки", "row": 2})
            with self.assertRaises(ValueError):
                build_task_report(root / "attention", root / "tasks", NOW)
            with self.assertRaises(ValueError):
                build_task_report(root / "attention", root / "wrong-date", NOW + timedelta(days=1))
            self.assertFalse((root / "wrong-date").exists())

    def test_corrupt_report_does_not_produce_tasks(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            source = root / "source.xlsx"
            make_workbook(source)
            package, _, _ = build_package(source, root / "stage")
            build_attention_report(package, root / "attention", NOW.date())
            (root / "attention/signals.jsonl").write_text("damaged", encoding="utf-8")
            with self.assertRaises(ValueError):
                build_task_report(root / "attention", root / "tasks", NOW)
            self.assertFalse((root / "tasks").exists())


class MilkTaskTests(unittest.TestCase):
    def test_generic_completion_and_cancel_do_not_clear_a_milk_restriction(self):
        given = NOW - timedelta(days=3)
        row = Treatment("t1", "a1", given, (Administration("d1", given),), 24, True, True, given)
        decision = evaluate_milk("a1", [row], NOW)
        task = reconcile_tasks([], [], NOW, "synthetic", [decision])[0]
        with self.assertRaises(ValueError):
            apply_task_action(task, action(task, "cancel", reason="Игнорировать"))
        task = apply_task_action(task, action(task, "start"))
        proof = completion(task, kind="milk_clearance")
        with self.assertRaises(ValueError):
            apply_task_action(task, action(task, "complete", completion=proof))
        clearance = Clearance("a1", decision.evidence_token, NOW, NOW, "vet-test")
        cleared = evaluate_milk("a1", [row], NOW, clearance)
        done = apply_task_action(task, action(task, "complete", completion=proof), cleared)
        self.assertEqual(done.status, "completed")
        self.assertEqual(decision.state, "review_required")

    def test_milk_duty_role_change_resets_assignee(self):
        given = NOW - timedelta(hours=1)
        row = Treatment("t1", "a1", given, (Administration("d1", given),), 24, True, True, given)
        decision = evaluate_milk("a1", [row], NOW)
        task = reconcile_tasks([], [], NOW, "synthetic", [decision])[0]
        task = apply_task_action(task, action(task, "assign", assignee_id="operator-test"))
        later = NOW + timedelta(days=2)
        updated = reconcile_tasks([task], [], later, "synthetic", [evaluate_milk("a1", [row], later)])[0]
        self.assertEqual(updated.recommended_role, "vet")
        self.assertIsNone(updated.assignee_id)


if __name__ == "__main__":
    unittest.main()
