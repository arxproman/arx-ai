"""Small durable runner for one approved local tool job.

The runner owns the job lifecycle; JobExecutor owns the dispatch boundary.
It deliberately runs one tool call per invocation so recovery and cancellation
remain explicit until the larger orchestrator loop is integrated.
"""
from pathlib import Path
import json
import uuid
import os
import tempfile

from .effects import EffectUnknown
from .job_executor import JobExecutor
from .job_store import Conflict
from .jobs import Job, JobStatus


class BoundedRunner:
    def __init__(self, jobs, approvals, effects, tools, *, owner="runner", lease_ttl=60,
                 approval_ttl=60):
        self.jobs = jobs
        self.approvals = approvals
        self.effects = effects
        self.executor = JobExecutor(jobs, approvals, effects, tools)
        self.owner = owner
        self.lease_ttl = lease_ttl
        self.approval_ttl = approval_ttl

    def run_tool(self, *, workspace, tool, args, allowed_tools=None, policy="v1",
                 artifact=None, job_id=None):
        """Run exactly one approved tool call and persist its terminal result."""
        if not workspace or not isinstance(args, dict):
            raise ValueError("workspace and object args are required")
        job_id = job_id or "job_" + uuid.uuid4().hex
        job = Job(job_id, str(workspace), {"tool": tool, "args": args},
                  allowed_tools=(tool,) if allowed_tools is None else tuple(allowed_tools))
        if artifact is not None:
            path = Path(artifact).resolve()
            if path.parent != Path(workspace).resolve() or path.exists():
                raise ValueError("Expected a new file directly inside workspace")
        self.jobs.create(job)
        token = self.approvals.request(job_id, "step_0", tool, args, policy, self.approval_ttl)
        return self.execute(job_id, token, policy=policy, artifact=artifact)

    def execute(self, job_id, token, *, policy="v1", artifact=None):
        """Execute a persisted request using a separately issued approval."""
        epoch = self.jobs.claim(job_id, self.owner, self.lease_ttl)
        job, version = self.jobs.get(job_id)
        tool, args = job.input["tool"], job.input["args"]
        workspace = job.workspace
        try:
            if job.status == JobStatus.QUEUED:
                self.jobs.save(job.transition(JobStatus.RUNNING), version, self.owner, epoch)
            result = self.executor.dispatch(job_id, "step_0", "call_0", tool, args,
                                             policy, token, owner=self.owner, epoch=epoch)
            job, version = self.jobs.get(job_id)
            if job.cancel_requested:
                raise Conflict("Cancellation requested")
            publish = None
            artifacts = tuple(job.artifacts)
            if artifact is not None:
                path = Path(artifact).absolute()
                root = Path(workspace).resolve()
                if path.parent != root:
                    raise ValueError("artifact must be inside workspace")
                data = json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False)
                def publish():
                    if path.exists():
                        if path.read_text(encoding="utf-8") == data:
                            return
                        raise FileExistsError(path)
                    with tempfile.NamedTemporaryFile(dir=root, mode="w", encoding="utf-8") as stream:
                        stream.write(data)
                        stream.flush()
                        os.fsync(stream.fileno())
                        os.link(stream.name, path)
                    dir_fd = os.open(root, os.O_RDONLY)
                    try:
                        os.fsync(dir_fd)
                    finally:
                        os.close(dir_fd)
                    dir_fd = os.open(root, os.O_RDONLY)
                    try:
                        os.fsync(dir_fd)
                    finally:
                        os.close(dir_fd)
                    dir_fd = os.open(root, os.O_RDONLY)
                    try:
                        os.fsync(dir_fd)
                    finally:
                        os.close(dir_fd)
                artifacts = artifacts + (str(path),)
            finished = job.transition(JobStatus.COMPLETED, output={"result": result},
                                      artifacts=artifacts, evidence=("dispatch:observed",))
            self.jobs.save(finished, version, self.owner, epoch, publish=publish)
            return self.jobs.get(job_id)[0]
        except Exception as exc:
            current, version = self.jobs.get(job_id)
            if current.cancel_requested and current.status == JobStatus.RUNNING:
                cancelled = current.transition(JobStatus.CANCELLED)
                self.jobs.save(cancelled, version, self.owner, epoch)
                return cancelled
            if current.status not in (JobStatus.CANCELLED, JobStatus.FAILED, JobStatus.COMPLETED):
                try:
                    error = "effect_unknown" if isinstance(exc, EffectUnknown) else str(exc)
                    self.jobs.save(current.transition(JobStatus.FAILED, output={"error": error}),
                                   version, self.owner, epoch)
                except Conflict:
                    pass
            raise
        finally:
            try:
                self.jobs.release(job_id, self.owner, epoch)
            except Conflict:
                pass  # A successor already owns this job.

