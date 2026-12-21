import tempfile
import unittest
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from arx.core.job_approvals import ApprovalStore, fingerprint

class ApprovalTests(unittest.TestCase):
    def test_binding_expiry_and_race(self):
        with tempfile.TemporaryDirectory() as d:
            now=[10]
            s=ApprovalStore(Path(d)/"db",lambda:now[0])
            token=s.request("j","s","read",{"a":1,"b":2},"v1",5)
            self.assertFalse(s.consume(token,"j","s","read",{"a":1},"v1"))
            self.assertFalse(s.consume(token,"j","s","read",{"a":1,"b":2},"v2"))
            with ThreadPoolExecutor(max_workers=4) as pool:
                results=list(pool.map(lambda _:s.consume(token,"j","s","read",{"b":2,"a":1},"v1"),range(4)))
            self.assertEqual(sum(results),1)
            token=s.request("j","s","read",{},"v1",1)
            now[0]=11
            self.assertFalse(s.consume(token,"j","s","read",{},"v1"))
