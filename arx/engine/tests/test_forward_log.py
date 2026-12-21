from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from arx.tools.forward_log import DAY, record


class ForwardTests(unittest.TestCase):
    def test_freeze_and_settle(self):
        with TemporaryDirectory() as tmp:
            report = dict(pair="BTC_USDT",sha256="test",results={"ema":{"signal":1},"skip":{"signal":0}})
            def run(day,last,close=3):
                return record(report,[(last*DAY,2,4,1,close)],day*DAY+5,Path(tmp))
            self.assertIsNone(run(10,8)["saved"])
            self.assertEqual(run(10,9)["saved"]["ema"],1)
            report["results"]["ema"]["signal"] = -1
            self.assertEqual(run(10,9)["saved"]["ema"],1)
            self.assertEqual(run(11,10)["settled"],0)
            self.assertEqual(run(12,11)["stats"]["ema"],dict(n=1,hits=1))
            self.assertEqual(run(12,11,1)["stats"]["ema"],dict(n=1,hits=1))
            self.assertEqual(run(13,12,2)["stats"]["skip"]["n"],0)
            report["pair"]="ETH_USDT"
            self.assertEqual(run(13,12)["settled"],0)
