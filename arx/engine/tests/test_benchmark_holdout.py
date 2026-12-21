"""Offline checks for chronological directional evaluation."""
import random
import unittest
from unittest.mock import patch

from arx.tools import analysis


def candles(closes):
    return [{"t": i, "open": c, "high": c*1.001, "low": c*.999, "close": c}
            for i, c in enumerate(closes)]


class BenchmarkTests(unittest.TestCase):
    def test_holdout_uses_only_past_and_no_live_sentiment(self):
        rows = candles([100 * 1.001**i for i in range(400)])
        lengths = []
        def signal(past, sentiment):
            self.assertIsNone(sentiment)
            self.assertEqual(past[-1]["t"], len(past)-1)
            lengths.append(len(past))
            return .8, []
        with patch.object(analysis, "_signals", signal), patch.object(analysis, "_fng", side_effect=AssertionError):
            result = analysis.prediction_benchmark({"ohlc": rows, "horizon": 5})
        self.assertEqual(lengths[0], result["split_bar"]+1)
        self.assertTrue(all(b-a == 5 for a,b in zip(lengths,lengths[1:])))
        self.assertLess(lengths[-1]-1+5, len(rows))
        self.assertEqual(result["hit_rate_pct"], 100)
        self.assertEqual(result["baselines"]["training_majority_pct"], 100)
        self.assertTrue(result["target_85"]["point_estimate_met"])
        self.assertFalse(result["target_85"]["lower_bound_met"])

    def test_down_confidence_flat_outcomes_and_abstention(self):
        rows = candles([100.0]*400)
        with patch.object(analysis, "_signals", return_value=(-.8, [])):
            result = analysis.prediction_benchmark({"ohlc": rows, "horizon": 2})
            abstain = analysis.prediction_benchmark({"ohlc": rows, "min_confidence": .85})
        self.assertEqual(result["hit_rate_pct"], 0)
        self.assertEqual(result["calibration"]["high"]["mean_confidence_pct"], 78)
        self.assertEqual(result["baselines"]["coin_flip_expected_pct"], 0)
        self.assertEqual(abstain["coverage_pct"], 0)
        self.assertIsNone(abstain["wilson_95_pct"])
        self.assertIsNone(abstain["hit_rate_pct"])

    def test_validation(self):
        rows = candles([100.0]*400)
        for horizon in (0, -1, 101, 2.5, True):
            with self.assertRaises(ValueError):
                analysis.prediction_benchmark({"ohlc": rows, "horizon": horizon})
        for minimum in (.49, .86, float("nan"), True):
            with self.assertRaises(ValueError):
                analysis.prediction_benchmark({"ohlc": rows, "min_confidence": minimum})
        rows[100]["close"] = float("nan")
        with self.assertRaises(ValueError):
            analysis.prediction_benchmark({"ohlc": rows})
        rows = candles([100.0]*400)
        rows[100]["t"] = -1
        with self.assertRaises(ValueError):
            analysis.prediction_benchmark({"ohlc": rows})

    def test_random_fixture_is_not_claimed_as_85(self):
        rng = random.Random(42)
        prices, value = [], 100.0
        for _ in range(2000):
            value *= 1 + (rng.random()-.5)*.02
            prices.append(value)
        result = analysis.prediction_benchmark({"ohlc": candles(prices), "horizon": 5})
        self.assertLess(result["hit_rate_pct"], 65)
        self.assertFalse(result["target_85"]["lower_bound_met"])
        print("Random fixture:", result["hit_rate_pct"], result["wilson_95_pct"],
              "n=", result["predictions"], "baselines=", result["baselines"])


if __name__ == "__main__":
    unittest.main()
