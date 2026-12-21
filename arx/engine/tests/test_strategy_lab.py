import unittest
from unittest.mock import patch
from arx.tools import strategy_lab as lab


class StrategyTests(unittest.TestCase):
    def setUp(self):
        self.rows = [[str(i*lab.DAY),"1",str(100+i%7),"110","90","103","1","true"]
                     for i in range(500)]
        self.bars = lab.candles(self.rows, 500*lab.DAY)

    def test_closed_only(self):
        self.rows[-2][-1] = "false"
        self.assertEqual(len(lab.candles(self.rows,499*lab.DAY)),498)

    def test_invalid_or_missing_bars_fail_closed(self):
        for value in ("nan","inf","0","111"):
            self.rows[100][2] = value
            with self.assertRaises(ValueError):
                lab.candles(self.rows,500*lab.DAY)
        del self.rows[100]
        with self.assertRaises(ValueError):
            lab.candles(self.rows,500*lab.DAY)

    def test_future_cannot_change_predictions(self):
        self.assertEqual(list(lab.signals(self.bars[:390])),
                         [(i,c) for i,c in lab.signals(self.bars) if i<390])

    def test_test_period_and_baseline(self):
        report = lab.evaluate("TEST",self.bars)
        up = report["results"]["up"]
        self.assertEqual(up["signal"],1)
        self.assertEqual(report["results"]["knn"]["signal"],list(lab.signals(self.bars))[-1][1]["knn"])
        self.assertEqual(up["n"],150)
        self.assertEqual(up["hits"],sum(x[4]>x[1] for x in self.bars[350:]))
        self.assertEqual(up["coverage"],100)

    def test_fees_flats_and_target(self):
        result = lab.score([.001,0],4)
        self.assertEqual(result["net_bps"],-25)
        self.assertEqual(result["accuracy"],50)
        self.assertEqual(result["coverage"],50)
        self.assertIsNone(lab.score([],10)["accuracy"])
        self.assertFalse(lab.score([1]*30,300)["above_target"])
        self.assertFalse(lab.score([1]*85+[-.01]*15,100)["above_target"])
        self.assertTrue(lab.score([.01]*100,100)["above_target"])

    @patch.object(lab,"_load",side_effect=TimeoutError)
    def test_no_synthetic_fallback(self,load):
        self.assertIn("error",lab.benchmark("../"))
        load.assert_not_called()
        self.assertIn("error",lab.benchmark("bitcoin"))
