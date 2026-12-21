"""SQLite job snapshots, append-only events and fenced worker leases."""
import sqlite3
import time
from contextlib import contextmanager
from .jobs import Job, JobStatus


class Conflict(Exception):
    pass


class JobStore:
    def __init__(self, path, clock=time.time):
        self.path, self.clock = str(path), clock
        with self._transaction() as db:
            db.execute("CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, payload TEXT NOT NULL, version INTEGER NOT NULL, owner TEXT, expires REAL, epoch INTEGER NOT NULL DEFAULT 0)")
            db.execute("CREATE TABLE IF NOT EXISTS events (job_id TEXT NOT NULL, version INTEGER NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(job_id,version))")

    @contextmanager
    def _transaction(self):
        db = sqlite3.connect(self.path, timeout=10)
        try:
            db.execute("BEGIN IMMEDIATE")
            yield db
            db.commit()
        except BaseException:
            db.rollback()
            raise
        finally:
            db.close()

    def create(self, job):
        with self._transaction() as db:
            try:
                db.execute("INSERT INTO jobs(id,payload,version) VALUES(?,?,0)", (job.id, job.to_json()))
            except sqlite3.IntegrityError as exc:
                raise Conflict("Job exists") from exc
            db.execute("INSERT INTO events VALUES(?,?,?)", (job.id, 0, job.to_json()))

    def get(self, job_id):
        with self._transaction() as db:
            row = db.execute("SELECT payload,version FROM jobs WHERE id=?", (job_id,)).fetchone()
            if row is None:
                raise KeyError(job_id)
            return Job.from_json(row[0]), row[1]

    def claim(self, job_id, owner, ttl):
        if not owner or ttl <= 0:
            raise ValueError("Owner and positive TTL required")
        with self._transaction() as db:
            now = self.clock()
            row = db.execute("SELECT payload,owner,expires,epoch FROM jobs WHERE id=?", (job_id,)).fetchone()
            if row is None:
                raise KeyError(job_id)
            job = Job.from_json(row[0])
            if job.deadline is not None and now >= job.deadline:
                raise Conflict("Job deadline expired")
            if job.status not in (JobStatus.QUEUED, JobStatus.RUNNING):
                raise Conflict("Job is not runnable")
            if row[1] and row[2] > now:
                raise Conflict("Lease held")
            epoch = row[3] + 1
            db.execute("UPDATE jobs SET owner=?,expires=?,epoch=? WHERE id=?", (owner, now+ttl, epoch, job_id))
            return epoch

    def save(self, job, version, owner, epoch, *, publish=None):
        payload = job.to_json()
        with self._transaction() as db:
            row = db.execute("SELECT payload,version,owner,expires,epoch FROM jobs WHERE id=?", (job.id,)).fetchone()
            if not row or row[1] != version or row[2] != owner or row[4] != epoch or row[3] <= self.clock():
                raise Conflict("Stale version or lease")
            previous = Job.from_json(row[0])
            if previous.cancel_requested and job.status != JobStatus.CANCELLED:
                raise Conflict("Cancellation requested")
            if job.status != previous.status:
                previous.transition(job.status)
            if publish is not None:
                # Serialize publication with cancellation and lease replacement.
                now = self.clock()
                if (job.status != JobStatus.COMPLETED or row[3] <= now or
                        (previous.deadline is not None and now >= previous.deadline)):
                    raise Conflict("Artifact publication expired")
                publish()
            db.execute("UPDATE jobs SET payload=?,version=? WHERE id=?", (payload, version+1, job.id))
            db.execute("INSERT INTO events VALUES(?,?,?)", (job.id, version+1, payload))
            return version+1

    def list_stale(self):
        with self._transaction() as db:
            rows = db.execute("SELECT payload FROM jobs WHERE owner IS NOT NULL AND expires<=?", (self.clock(),)).fetchall()
            return [j for row in rows if (j := Job.from_json(row[0])).status == JobStatus.RUNNING]

    def events(self, job_id):
        with self._transaction() as db:
            return [(v, Job.from_json(p)) for v,p in db.execute(
                "SELECT version,payload FROM events WHERE job_id=? ORDER BY version", (job_id,))]

    def request_cancel(self, job_id):
        with self._transaction() as db:
            row = db.execute("SELECT payload,version FROM jobs WHERE id=?", (job_id,)).fetchone()
            if row is None:
                raise KeyError(job_id)
            job, version = Job.from_json(row[0]), row[1]
            if job.status in (JobStatus.COMPLETED, JobStatus.FAILED, JobStatus.CANCELLED):
                return job
            from dataclasses import replace
            job = replace(job, cancel_requested=True)
            if job.status != JobStatus.RUNNING:
                job = job.transition(JobStatus.CANCELLED)
            payload = job.to_json()
            db.execute("UPDATE jobs SET payload=?,version=? WHERE id=?", (payload,version+1,job_id))
            db.execute("INSERT INTO events VALUES(?,?,?)", (job_id,version+1,payload))
            return job

    def renew(self, job_id, owner, epoch, ttl):
        if ttl <= 0:
            raise ValueError("Positive TTL required")
        with self._transaction() as db:
            now = self.clock()
            result = db.execute(
                "UPDATE jobs SET expires=? WHERE id=? AND owner=? AND epoch=? AND expires>?",
                (now+ttl, job_id, owner, epoch, now))
            if result.rowcount != 1:
                raise Conflict("Lease expired or replaced")

    def release(self, job_id, owner, epoch):
        with self._transaction() as db:
            result = db.execute(
                "UPDATE jobs SET owner=NULL,expires=NULL WHERE id=? AND owner=? AND epoch=?",
                (job_id, owner, epoch))
            if result.rowcount != 1:
                raise Conflict("Lease replaced")
