from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from arx.tools import daily_trade, strategy_lab


class DailyTests(unittest.TestCase):
    @patch.object(daily_trade,"benchmark")
    def test_partial_failure_preserves_success(self,bench):
        good = dict(signal_day="2026-12-18",forward=dict(day="2026-12-18",saved={"up":1},settled=0))
        bench.side_effect = [TimeoutError(),good,good,dict(error="no feed")]
        with TemporaryDirectory() as d:
            for n in (1,2):
                self.assertEqual(daily_trade.run(Path(d)),1)
                self.assertEqual(len(list(Path(d).glob("*.json"))),n)

    @patch.object(strategy_lab,"signals")
    def test_skip_intervening_candle(self,predict):
        bars = [(i*86400,10,12,8,11 if i%2 else 9) for i in range(500)]
        predict.return_value = [(i,{"rule":1 if i%2 else -1}) for i in range(500)]
        result = strategy_lab.evaluate("TEST",bars)
        self.assertEqual(result["results"]["rule"]["hits"],150)
        self.assertEqual(result["lead_days"],2)
