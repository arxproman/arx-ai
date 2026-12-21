"""Serializable job contract. Persistence and leases belong to the job store."""
from dataclasses import asdict, dataclass, field, replace
from enum import Enum
import json


class JobStatus(str, Enum):
    QUEUED = "queued"
    RUNNING = "running"
    WAITING_APPROVAL = "waiting_approval"
    BLOCKED = "blocked"
    CANCELLED = "cancelled"
    FAILED = "failed"
    COMPLETED = "completed"


TRANSITIONS = {
    JobStatus.QUEUED: {JobStatus.RUNNING, JobStatus.CANCELLED, JobStatus.BLOCKED},
    JobStatus.RUNNING: {JobStatus.WAITING_APPROVAL, JobStatus.BLOCKED,
                        JobStatus.CANCELLED, JobStatus.FAILED, JobStatus.COMPLETED},
    JobStatus.WAITING_APPROVAL: {JobStatus.QUEUED, JobStatus.CANCELLED, JobStatus.BLOCKED},
    JobStatus.BLOCKED: {JobStatus.QUEUED, JobStatus.CANCELLED, JobStatus.FAILED},
    JobStatus.CANCELLED: set(),
    JobStatus.FAILED: set(),
    JobStatus.COMPLETED: set(),
}


@dataclass(frozen=True)
class Job:
    id: str
    workspace: str
    input: dict
    parent: str | None = None
    status: JobStatus = JobStatus.QUEUED
    actual_model: str = ""
    provider: str = ""
    allowed_tools: tuple[str, ...] = ()
    deadline: float | None = None
    cost_cap: float | None = None
    resource_caps: dict = field(default_factory=dict)
    output: dict | None = None
    cancel_requested: bool = False
    checkpoint: dict = field(default_factory=dict)
    artifacts: tuple[str, ...] = ()
    evidence: tuple[str, ...] = ()

    def transition(self, target: JobStatus, **changes) -> "Job":
        target = JobStatus(target)
        if target not in TRANSITIONS[self.status]:
            raise ValueError(f"Invalid transition {self.status.value} -> {target.value}")
        if "id" in changes or "status" in changes:
            raise ValueError("Job identity and status cannot be overridden")
        return replace(self, status=target, **changes)

    def to_json(self) -> str:
        return json.dumps(asdict(self), ensure_ascii=False, allow_nan=False)

    @classmethod
    def from_json(cls, data: str) -> "Job":
        fields = json.loads(data)
        fields["status"] = JobStatus(fields["status"])
        for key in ("allowed_tools", "artifacts", "evidence"):
            fields[key] = tuple(fields.get(key, ()))
        return cls(**fields)
