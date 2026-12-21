import unittest
from arx.tools.tradelab_bridge import tradelab_sizing, tradelab_plan, tradelab_source_status

class TestTradeLabBridge(unittest.TestCase):
    def test_source_files_present(self):
        s = tradelab_source_status()
        self.assertTrue(s["ok"])

    def test_sizing_basic(self):
        r = tradelab_sizing(10000, 1, 50, 0)
        self.assertAlmostEqual(r["budget"], 100.0)
        self.assertAlmostEqual(r["lot"], 2.0)
        self.assertFalse(r["skip"])

    def test_plan_rr(self):
        r = tradelab_plan({'equity':10000,'risk_pct':1,'entry':100,'stop':95,'target':110,'side':'buy','value_per_unit':100})
        self.assertEqual(r["rr"], 2.0)
        self.assertEqual(r["side"], "buy")

    def test_bad_side(self):
        r = tradelab_plan({'equity':10000,'risk_pct':1,'entry':100,'stop':95,'target':110,'side':'x'})
        self.assertIn("error", r)

if __name__ == "__main__":
    unittest.main()
