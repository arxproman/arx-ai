"""Local orchestrator API. Only the built-in clock report is enabled."""
import uuid
from pathlib import Path

from .bounded_runner import BoundedRunner
from .effects import Effects
from .job_approvals import ApprovalStore
from .job_store import JobStore, Conflict
from .jobs import Job, JobStatus


class LocalJobs:
    def __init__(self, workspace, clock_tool):
        self.root = Path(workspace).resolve(strict=True)
        db = self.root / ".arx-jobs.sqlite"
        if db.is_symlink() or clock_tool.name != "time_now" or not clock_tool.safe:
            raise PermissionError("Invalid local job configuration")
        self.jobs = JobStore(db)
        self.approvals = ApprovalStore(db)
        self.runner = BoundedRunner(self.jobs, self.approvals, Effects(db),
                                    {"time_now": (lambda args, key: clock_tool.run(args), False)})

    def prepare(self):
        job = Job(uuid.uuid4().hex, str(self.root), {"tool": "time_now", "args": {}},
                  allowed_tools=("time_now",), deadline=self.jobs.clock() + 300)
        self.jobs.create(job)
        return job

    def cancel(self, job_id):
        return self.jobs.request_cancel(job_id)

    def status(self, job_id):
        return self.jobs.get(job_id)[0]

    def events(self, job_id):
        return self.jobs.events(job_id)

    def confirm(self, job_id):
        job = self.status(job_id)
        # A fresh confirmation can recover an interrupted run. The lease
        # claim still rejects a live worker and pending effects fail closed.
        if job.status not in (JobStatus.QUEUED, JobStatus.RUNNING):
            raise Conflict("Request is no longer runnable")
        if (uuid.UUID(job_id).hex != job_id or job.workspace != str(self.root)
                or job.input != {"tool": "time_now", "args": {}}):
            raise PermissionError("Invalid clock request")
        token = self.approvals.request(job_id, "step_0", "time_now", {}, "v1", 60)
        return self.runner.execute(job_id, token, artifact=self.root / (job_id + ".json"))
