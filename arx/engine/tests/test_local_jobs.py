import json
import tempfile
import unittest
from pathlib import Path

from arx.core.orchestrator import Orchestrator
from arx.core.job_store import Conflict
from arx.core.jobs import JobStatus


class LocalJobTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.orch = Orchestrator(backend=object())
        self.api = self.orch.local_jobs(self.root)
        self.job = self.api.prepare()

    def test_reopen_confirm_and_replay(self):
        api = Orchestrator(backend=object()).local_jobs(self.root)
        self.assertFalse(list(self.root.glob("*.json")))
        result = api.confirm(self.job.id)
        data = json.loads(Path(result.artifacts[0]).read_text())
        self.assertIn("iso", data)
        self.assertEqual(data, result.output["result"])
        self.assertEqual([j.status.value for _, j in self.api.events(self.job.id)],
                         ["queued", "running", "completed"])
        with self.assertRaises(Conflict):
            self.api.confirm(self.job.id)

    def test_cancel_survives_reopen(self):
        self.api.cancel(self.job.id)
        with self.assertRaises(Conflict):
            self.orch.local_jobs(self.root).confirm(self.job.id)
        self.assertFalse(list(self.root.glob("*.json")))

    def test_cancel_during_call(self):
        def stop(args, key):
            self.api.cancel(self.job.id)
            return {}
        self.api.runner.executor.tools["time_now"] = (stop, False)
        self.assertEqual(self.api.confirm(self.job.id).status, JobStatus.CANCELLED)
        self.assertFalse(list(self.root.glob("*.json")))

    def test_existing_file_preserved(self):
        path = self.root / (self.job.id + ".json")
        path.write_text("original")
        with self.assertRaises(FileExistsError):
            self.api.confirm(self.job.id)
        self.assertEqual(path.read_text(), "original")

    def test_recover_completed_effect_before_artifact(self):
        store = self.api.jobs
        epoch = store.claim(self.job.id, "old", 10)
        store.save(self.job.transition(JobStatus.RUNNING), 0, "old", epoch)
        token = self.api.approvals.request(self.job.id, "step_0", "time_now", {}, "v1", 60)
        original = self.api.runner.executor.dispatch(
            self.job.id, "step_0", "call_0", "time_now", {}, "v1", token,
            owner="old", epoch=epoch)
        reopened = self.orch.local_jobs(self.root)
        with self.assertRaises(Conflict):
            reopened.confirm(self.job.id)
        reopened.jobs.clock = lambda: self.job.deadline - 1
        reopened.runner.executor.tools["time_now"] = (lambda *_: self.fail("repeated"), False)
        recovered = reopened.confirm(self.job.id)
        self.assertEqual(json.loads(Path(recovered.artifacts[0]).read_text()), original)

class PublicationTests(unittest.TestCase):
    def test_cancel_after_dispatch_before_publication(self):
        with tempfile.TemporaryDirectory() as tmp:
            api = Orchestrator(backend=object()).local_jobs(tmp)
            job = api.prepare()
            save = api.jobs.save
            def intercept(*args, **kwargs):
                if kwargs.get("publish"):
                    api.cancel(job.id)
                return save(*args, **kwargs)
            api.jobs.save = intercept
            self.assertEqual(api.confirm(job.id).status, JobStatus.CANCELLED)
            self.assertFalse(list(Path(tmp).glob("*.json")))

    def test_expired_job_cannot_start(self):
        with tempfile.TemporaryDirectory() as tmp:
            api = Orchestrator(backend=object()).local_jobs(tmp)
            job = api.prepare()
            api.jobs.clock = lambda: job.deadline
            with self.assertRaises(Conflict):
                api.confirm(job.id)
            self.assertFalse(list(Path(tmp).glob("*.json")))