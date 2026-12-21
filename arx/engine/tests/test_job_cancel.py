import tempfile
import unittest
from pathlib import Path
from arx.core.jobs import Job, JobStatus
from arx.core.job_store import JobStore, Conflict

class CancelTests(unittest.TestCase):
    def test_queued_cancel(self):
        with tempfile.TemporaryDirectory() as d:
            s=JobStore(Path(d)/"db")
            s.create(Job("j","/tmp",{}))
            self.assertEqual(s.request_cancel("j").status,JobStatus.CANCELLED)
            with self.assertRaises(Conflict): s.claim("j","worker",10)

    def test_running_cancel_fences_success(self):
        with tempfile.TemporaryDirectory() as d:
            s=JobStore(Path(d)/"db")
            j=Job("j","/tmp",{})
            s.create(j)
            epoch=s.claim("j","worker",10)
            j=j.transition(JobStatus.RUNNING)
            s.save(j,0,"worker",epoch)
            s.request_cancel("j")
            with self.assertRaises(Conflict):
                s.save(j.transition(JobStatus.COMPLETED),1,"worker",epoch)
            j,v=s.get("j")
            s.save(j.transition(JobStatus.CANCELLED),v,"worker",epoch)
            self.assertEqual(s.get("j")[0].status,JobStatus.CANCELLED)
