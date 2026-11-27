"""Synthetic workflow tests; durations are fixtures, not drug instructions."""

from dataclasses import replace
from datetime import date, datetime
import sys
import tempfile
from pathlib import Path
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from boviid_ml.rules import Administration, Treatment, Clearance, Acknowledgement, evaluate_milk, build_shift_list
from boviid_ml.rules.legacy import inspect_legacy_treatment, build_legacy_report


def at(value):
    return datetime.fromisoformat(value)


START = at("2026-10-01T08:00:00+05:00")
LAST = at("2026-10-02T08:00:00+05:00")
END = at("2026-10-04T08:00:00+05:00")
AFTER = at("2026-10-05T08:00:00+05:00")


def treatment(**kwargs):
    result = Treatment("t1", "a1", START, (Administration("d1", START), Administration("d2", LAST)),
                       48, True, True, LAST)
    return replace(result, **kwargs)


def clearance_for(rows, now=AFTER, **kwargs):
    token = evaluate_milk("a1", rows, now).evidence_token
    return replace(Clearance("a1", token, now, now, "vet-test"), **kwargs)


class MilkRuleTests(unittest.TestCase):
    def test_absence_of_records_is_not_clearance(self):
        decision = evaluate_milk("a1", [], AFTER)
        self.assertEqual(decision.state, "no_recorded_treatment")
        self.assertIsNone(decision.requires_separate_milk)
        self.assertFalse(decision.clearance_recorded)

    def test_countdown_uses_actual_last_dose_in_hours(self):
        decision = evaluate_milk("a1", [treatment()], at("2026-10-04T07:59:59+05:00"))
        self.assertEqual(decision.state, "withhold")
        self.assertEqual(decision.earliest_review_at, "2026-10-04T03:00:00+00:00")
        self.assertTrue(decision.requires_separate_milk)

    def test_period_boundary_is_review_not_automatic_release(self):
        decision = evaluate_milk("a1", [treatment()], END)
        self.assertEqual(decision.state, "review_required")
        self.assertNotIn("withdrawal_not_elapsed", decision.reason_codes)
        self.assertFalse(decision.clearance_recorded)

    def test_zero_hours_does_not_implicitly_release(self):
        decision = evaluate_milk("a1", [treatment(withdrawal_hours=0)], AFTER)
        self.assertEqual(decision.state, "review_required")
        self.assertFalse(decision.clearance_recorded)

    def test_missing_actual_administrations_cannot_be_imputed_from_course(self):
        decision = evaluate_milk("a1", [treatment(administrations=())], AFTER)
        self.assertIn("actual_administrations_missing", decision.reason_codes)
        self.assertIsNone(decision.earliest_review_at)

    def test_incomplete_history_or_unconfirmed_protocol_requires_review(self):
        for row in (treatment(administrations_complete=False), treatment(withdrawal_confirmed=False),
                    treatment(withdrawal_hours=None)):
            with self.subTest(row=row):
                decision = evaluate_milk("a1", [row], AFTER)
                self.assertEqual(decision.state, "review_required")
                self.assertIsNone(decision.earliest_review_at)

    def test_open_course_has_no_final_countdown(self):
        decision = evaluate_milk("a1", [treatment(completed_at=None)], AFTER)
        self.assertEqual(decision.state, "withhold")
        self.assertIsNone(decision.earliest_review_at)

    def test_explicit_clearance_is_bound_to_the_current_evidence(self):
        rows = [treatment()]
        decision = evaluate_milk("a1", rows, AFTER, clearance_for(rows))
        self.assertTrue(decision.clearance_recorded)
        self.assertFalse(decision.requires_separate_milk)
        self.assertEqual(evaluate_milk("a1", rows, AFTER, clearance_for(rows, evidence_token="stale")).state,
                         "review_required")

    def test_animal_and_protocol_change_invalidate_clearance(self):
        rows = [treatment()]
        wrong = clearance_for(rows, animal_id="a2")
        self.assertFalse(evaluate_milk("a1", rows, AFTER, wrong).clearance_recorded)
        changed = [treatment(protocol_revision="2")]
        self.assertFalse(evaluate_milk("a1", changed, AFTER, clearance_for(rows)).clearance_recorded)

    def test_new_dose_extends_period_and_invalidates_old_release_after_it_elapsed(self):
        original = [treatment()]
        approved = clearance_for(original)
        newer = at("2026-10-06T08:00:00+05:00")
        row = treatment(administrations=(*treatment().administrations, Administration("d3", newer)), completed_at=newer)
        self.assertEqual(evaluate_milk("a1", [row], newer, approved).state, "withhold")
        decision = evaluate_milk("a1", [row], at("2026-10-09T08:00:00+05:00"), approved)
        self.assertIn("clearance_evidence_mismatch", decision.reason_codes)

    def test_dose_after_course_completion_is_a_conflict(self):
        decision = evaluate_milk("a1", [treatment(completed_at=START)], AFTER)
        self.assertIn("administration_after_completion", decision.reason_codes)
        self.assertFalse(decision.clearance_recorded)

    def test_overlapping_treatments_need_review_of_combined_protocol(self):
        second = treatment(id="t2", administrations=(Administration("d3", LAST),))
        rows = [treatment(), second]
        approved = clearance_for(rows)
        decision = evaluate_milk("a1", rows, AFTER, approved)
        self.assertIn("combined_treatments_require_review", decision.reason_codes)
        self.assertTrue(evaluate_milk("a1", rows, AFTER,
                                     replace(approved, combined_treatments_reviewed=True)).clearance_recorded)

    def test_non_overlapping_treatments_do_not_need_combination_flag(self):
        later = at("2026-10-10T08:00:00+05:00")
        second = treatment(id="t2", started_at=later, administrations=(Administration("d3", later),),
                           completed_at=later, withdrawal_hours=0)
        now = at("2026-10-11T08:00:00+05:00")
        rows = [treatment(), second]
        self.assertTrue(evaluate_milk("a1", rows, now, clearance_for(rows, now)).clearance_recorded)

    def test_clearance_cannot_be_early_or_from_the_future(self):
        rows = [treatment()]
        for approved in (clearance_for(rows, approved_at=START, eligible_at=START),
                         clearance_for(rows, approved_at=at("2026-11-01T08:00:00+05:00")),
                         clearance_for(rows, eligible_at=at("2026-11-01T08:00:00+05:00"))):
            self.assertFalse(evaluate_milk("a1", rows, AFTER, approved).clearance_recorded)

    def test_utc_equivalence_and_input_order_do_not_change_evidence(self):
        first = evaluate_milk("a1", [treatment()], END)
        reversed_doses = treatment(administrations=tuple(reversed(treatment().administrations)))
        second = evaluate_milk("a1", [reversed_doses], at("2026-10-04T03:00:00+00:00"))
        self.assertEqual(first, second)

    def test_invalid_identifiers_durations_and_naive_times_fail_explicitly(self):
        for row in (treatment(animal_id="other"), treatment(withdrawal_hours=-1),
                    treatment(withdrawal_hours=float("nan")), treatment(withdrawal_hours=True),
                    treatment(started_at=datetime(2026, 10, 1)), treatment(protocol_revision=""),
                    treatment(administrations=(Administration("same", START), Administration("same", LAST)))):
            with self.subTest(row=row), self.assertRaises(ValueError):
                evaluate_milk("a1", [row], AFTER)
        with self.assertRaises(ValueError):
            evaluate_milk("a1", [treatment(), treatment()], AFTER)

    def test_future_treatments_are_excluded_from_the_past_snapshot(self):
        future = at("2026-11-01T08:00:00+05:00")
        row = treatment(id="future", started_at=future, administrations=(Administration("future-dose", future),),
                        completed_at=future)
        self.assertEqual(evaluate_milk("a1", [treatment()], AFTER).evidence_token,
                         evaluate_milk("a1", [row, treatment()], AFTER).evidence_token)


class ShiftRuleTests(unittest.TestCase):
    def test_acknowledgement_does_not_remove_restriction_and_does_not_cross_shifts(self):
        decision = evaluate_milk("a1", [treatment()], LAST)
        task = build_shift_list([decision], "morning", LAST)[0]
        ack = Acknowledgement("a1", "morning", task["id"], "operator-test", LAST)
        seen = build_shift_list([decision], "morning", LAST, [ack])[0]
        self.assertTrue(seen["acknowledged"])
        self.assertTrue(seen["requires_separate_milk"])
        self.assertFalse(build_shift_list([decision], "evening", LAST, [ack])[0]["acknowledged"])

    def test_changed_restriction_needs_new_acknowledgement(self):
        decision = evaluate_milk("a1", [treatment()], LAST)
        task = build_shift_list([decision], "s1", LAST)[0]
        ack = Acknowledgement("a1", "s1", task["id"], "operator-test", LAST)
        changed = evaluate_milk("a1", [treatment(protocol_revision="2")], LAST)
        self.assertFalse(build_shift_list([changed], "s1", LAST, [ack])[0]["acknowledged"])
        elapsed = evaluate_milk("a1", [treatment()], AFTER)
        self.assertFalse(build_shift_list([elapsed], "s1", AFTER, [ack])[0]["acknowledged"])

    def test_future_acknowledgements_and_stale_decisions_are_not_used(self):
        decision = evaluate_milk("a1", [treatment()], LAST)
        task = build_shift_list([decision], "s1", LAST)[0]
        ack = Acknowledgement("a1", "s1", task["id"], "operator-test", AFTER)
        self.assertFalse(build_shift_list([decision], "s1", LAST, [ack])[0]["acknowledged"])
        with self.assertRaises(ValueError):
            build_shift_list([decision], "s1", AFTER)


class LegacyRuleTests(unittest.TestCase):
    def record(self):
        return {"record_id": "r1", "source": {"sheet": "Ветжурнал", "row": 2}, "status": "ready",
                "data": {"event_date": "2026-10-01", "course_days": 3, "milk_withdrawal_days": 5},
                "match": {"registry_record_id": "registry-1", "candidate_registry_record_ids": ["registry-1"]},
                "issue_ids": []}

    def test_imported_courses_only_produce_labeled_planning_estimates(self):
        record = self.record()
        row = inspect_legacy_treatment(record, date(2026, 10, 5))
        self.assertTrue(row["estimated_window_open"])
        self.assertEqual(row["estimated_window_end_date"], "2026-10-09")
        self.assertFalse(row["operational"])
        self.assertFalse(row["milk_clearance_confirmed"])
        old = inspect_legacy_treatment(record, date(2026, 11, 27))
        self.assertFalse(old["estimated_window_open"])
        self.assertFalse(old["milk_clearance_confirmed"])
        self.assertIsNone(inspect_legacy_treatment(record, date(2026, 9, 30)))

    def test_unresolved_animal_and_missing_dates_are_preserved_for_review(self):
        record = self.record()
        record["status"] = "review"
        record["match"]["registry_record_id"] = None
        record["data"]["event_date"] = None
        row = inspect_legacy_treatment(record, date(2026, 10, 5))
        self.assertIn("import_review_required", row["reason_codes"])
        self.assertIn("planning_dates_incomplete", row["reason_codes"])
        self.assertFalse(row["operational"])

    def test_report_rejects_writing_inside_source_package(self):
        with tempfile.TemporaryDirectory() as temp:
            package = Path(temp) / "package"
            package.mkdir()
            with self.assertRaises(ValueError):
                build_legacy_report(package, package / "report", date(2026, 10, 5))


if __name__ == "__main__":
    unittest.main()
