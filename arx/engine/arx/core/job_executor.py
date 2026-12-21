"""Dispatch one approved tool call with durable effect tracking."""
import json
from pathlib import Path
from .job_approvals import fingerprint
from .job_store import Conflict
from .jobs import Job, JobStatus


class JobExecutor:
    def __init__(self, jobs, approvals, effects, tools):
        if len({Path(store.path).resolve() for store in (jobs, approvals, effects)}) != 1:
            raise ValueError("Jobs, approvals and effects must share one SQLite database")
        if jobs.path == ":memory:":
            raise ValueError("Dispatch requires a durable SQLite database")
        self.jobs, self.approvals, self.effects, self.tools = jobs, approvals, effects, tools

    def dispatch(self, job_id, step, call_id, tool, args, policy, approval, *, owner, epoch):
        # Freeze exactly the JSON arguments that approval authorizes.
        args = json.loads(json.dumps(args, allow_nan=False))
        fp = fingerprint(job_id, step, tool, args, policy)
        key = json.dumps([job_id, step, call_id], separators=(",", ":"))
        with self.jobs._transaction() as db:
            row = db.execute("SELECT payload,owner,expires,epoch FROM jobs WHERE id=?", (job_id,)).fetchone()
            now = self.jobs.clock()
            if not row or not owner or row[1] != owner or row[3] != epoch or row[2] is None or row[2] <= now:
                raise Conflict("Stale or expired dispatch lease")
            job = Job.from_json(row[0])
            if job.status != JobStatus.RUNNING or job.cancel_requested:
                raise PermissionError("Job is not running")
            if job.deadline is not None and now >= job.deadline:
                raise PermissionError("Deadline exceeded")
            if tool not in job.allowed_tools or tool not in self.tools:
                raise PermissionError("Tool not allowed")
            fn, idempotent = self.tools[tool]
            if not self.approvals.consume_in(db, approval, fp):
                raise PermissionError("Approval invalid")
            reservation, result = self.effects.reserve_in(db, key, fp, owner, epoch, idempotent)
        # Commit is the dispatch boundary. Cancellation after this point does
        # not undo external work; failures leave a pending/unknown effect.
        if reservation is None:
            return json.loads(result)
        result = fn(args, key)
        self.effects.finish(key, json.dumps(result, allow_nan=False), reservation)
        return result
