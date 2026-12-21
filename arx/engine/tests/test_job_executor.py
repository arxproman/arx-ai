import tempfile
import unittest
from pathlib import Path
from arx.core.jobs import Job, JobStatus
from arx.core.job_store import JobStore
from arx.core.job_approvals import ApprovalStore
from arx.core.effects import Effects
from arx.core.job_executor import JobExecutor

class ExecutorTests(unittest.TestCase):
    def test_scope_and_approval(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"db"
            jobs=JobStore(p); approvals=ApprovalStore(p); effects=Effects(p)
            j=Job("j","/tmp",{},allowed_tools=("read",))
            jobs.create(j)
            epoch=jobs.claim("j","worker",60)
            jobs.save(j.transition(JobStatus.RUNNING),0,"worker",epoch)
            calls=[]
            executor=JobExecutor(jobs,approvals,effects,{"read":(lambda args,key:calls.append(key) or "ok",False)})
            token=approvals.request("j","s","read",{},"v1",60)
            with self.assertRaises(PermissionError):
                executor.dispatch("j","s","c","read",{"changed":1},"v1",token,owner="worker",epoch=epoch)
            self.assertEqual(executor.dispatch("j","s","c","read",{},"v1",token,owner="worker",epoch=epoch),"ok")
            with self.assertRaises(PermissionError):
                executor.dispatch("j","s","c","read",{},"v1",token,owner="worker",epoch=epoch)
            self.assertEqual(len(calls),1)
