import tempfile
import unittest
from pathlib import Path
from arx.core.jobs import Job, JobStatus
from arx.core.job_store import JobStore, Conflict


class StoreTests(unittest.TestCase):
    def test_recovery_and_fencing(self):
        with tempfile.TemporaryDirectory() as d:
            clock=[100]
            store=JobStore(Path(d)/"jobs.db", lambda:clock[0])
            job=Job("one", "/workspace", {})
            store.create(job)
            epoch=store.claim("one","worker1",10)
            with self.assertRaises(Conflict):
                store.claim("one","worker2",10)
            running=job.transition(JobStatus.RUNNING, checkpoint={"cursor":1})
            store.save(running,0,"worker1",epoch)
            clock[0]=111
            reopened=JobStore(Path(d)/"jobs.db",lambda:clock[0])
            self.assertEqual(reopened.list_stale()[0].checkpoint,{"cursor":1})
            new_epoch=reopened.claim("one","worker2",10)
            with self.assertRaises(Conflict):
                store.save(running,1,"worker1",epoch)
            reopened.save(running.transition(JobStatus.COMPLETED),1,"worker2",new_epoch)
            self.assertEqual(len(reopened.events("one")),3)
            with self.assertRaises(Conflict):
                reopened.save(running,1,"worker2",new_epoch)
