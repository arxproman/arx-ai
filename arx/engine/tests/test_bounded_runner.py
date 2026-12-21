import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

from arx.core.bounded_runner import BoundedRunner
from arx.core.effects import Effects
from arx.core.job_approvals import ApprovalStore
from arx.core.job_store import JobStore
from arx.core.jobs import JobStatus


class BoundedRunnerTests(unittest.TestCase):
    def test_local_artifact_job_reaches_completed_with_evidence(self):
        with tempfile.TemporaryDirectory() as tmp:
            db = Path(tmp) / "jobs.db"
            workspace = Path(tmp) / "workspace"
            workspace.mkdir()
            runner = BoundedRunner(JobStore(db), ApprovalStore(db), Effects(db),
                                   {"write": (lambda args, key: {"text": args["text"]}, False)})
            job = runner.run_tool(workspace=workspace, tool="write", args={"text": "fixture"},
                                  artifact=workspace / "result.json")
            self.assertEqual(job.status, JobStatus.COMPLETED)
            self.assertEqual(job.output, {"result": {"text": "fixture"}})
            self.assertEqual(json.loads((workspace / "result.json").read_text()), {"text": "fixture"})
            self.assertEqual(job.evidence, ("dispatch:observed",))

    def test_artifact_path_traversal_fails_and_job_is_failed(self):
        with tempfile.TemporaryDirectory() as tmp:
            db = Path(tmp) / "jobs.db"
            workspace = Path(tmp) / "workspace"
            workspace.mkdir()
            runner = BoundedRunner(JobStore(db), ApprovalStore(db), Effects(db),
                                   {"write": (lambda args, key: "ok", False)})
            with self.assertRaises(ValueError):
                runner.run_tool(workspace=workspace, tool="write", args={}, artifact=workspace / ".." / "outside")

    def test_tool_failure_is_persisted_as_failed(self):
        with tempfile.TemporaryDirectory() as tmp:
            db = Path(tmp) / "jobs.db"
            workspace = Path(tmp) / "workspace"
            workspace.mkdir()
            def fail(args, key):
                raise RuntimeError("fixture failure")
            runner = BoundedRunner(JobStore(db), ApprovalStore(db), Effects(db), {"write": (fail, False)})
            with self.assertRaises(RuntimeError):
                runner.run_tool(workspace=workspace, tool="write", args={})
            jobs = JobStore(db)
            with sqlite3.connect(db) as conn:
                job_id = conn.execute("SELECT id FROM jobs").fetchone()[0]
            job, _ = jobs.get(job_id)
            self.assertEqual(job.status, JobStatus.FAILED)
            self.assertEqual(job.output, {"error": "fixture failure"})

