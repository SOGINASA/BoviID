"""Paired uncertainty must not turn a zero or uncertain gain into a readiness claim."""

import unittest

from boviid_ml.models.conception import libraries
from boviid_ml.models.conception_audit import paired_intervals


class PairedAuditTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            libraries()
        except RuntimeError:
            raise unittest.SkipTest("Install .[training]")

    def test_equal_probabilities_have_zero_gain(self):
        rows = [{"animal_id": f"a{i // 2}", "target": i % 2, "reference": 0.4, "candidate": 0.4} for i in range(20)]
        report = paired_intervals(rows, repeats=100)
        self.assertEqual(report["mean_log_loss_gain"], 0)
        self.assertEqual(report["log_loss_gain_95ci"], [0, 0])
        self.assertFalse(report["paired_interval_excludes_zero"])
        self.assertEqual(report["animals"], 10)
        self.assertFalse(report["independent_confirmation"])

    def test_clear_improvement_is_paired_but_not_independent_confirmation(self):
        rows = [{"animal_id": f"a{i // 2}", "target": i % 2, "reference": 0.5, "candidate": 0.9 if i % 2 else 0.1} for i in range(20)]
        report = paired_intervals(rows, repeats=100)
        self.assertGreater(report["log_loss_gain_95ci"][0], 0)
        self.assertTrue(report["paired_interval_excludes_zero"])
        self.assertFalse(report["independent_confirmation"])

    def test_invalid_probabilities_and_empty_input_are_rejected(self):
        with self.assertRaises(ValueError):
            paired_intervals([])
        with self.assertRaises(ValueError):
            paired_intervals([{"animal_id": "a", "target": 1, "reference": 0.5, "candidate": 31}])


if __name__ == "__main__":
    unittest.main()
