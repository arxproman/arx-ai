import tempfile
import unittest
from pathlib import Path
from arx.core.jobs import Job
from arx.core.job_store import JobStore, Conflict

class LeaseTests(unittest.TestCase):
    def test_renew_and_release(self):
        with tempfile.TemporaryDirectory() as d:
            now=[0];s=JobStore(Path(d)/"db",lambda:now[0])
            s.create(Job("j","/tmp",{}))
            e=s.claim("j","a",10)
            now[0]=9;s.renew("j","a",e,10)
            now[0]=11
            with self.assertRaises(Conflict): s.claim("j","b",10)
            now[0]=20
            with self.assertRaises(Conflict): s.renew("j","a",e,10)
            e2=s.claim("j","b",10)
            with self.assertRaises(Conflict): s.release("j","a",e)
            s.release("j","b",e2)
            s.claim("j","c",10)
