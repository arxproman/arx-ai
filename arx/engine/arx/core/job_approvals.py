"""Durable, single-use approvals bound to a job step and policy version."""
import hashlib
import json
import secrets
import sqlite3
from contextlib import closing
import time


def fingerprint(job, step, tool, args, policy):
    data = json.dumps([job, step, tool, args, policy], sort_keys=True,
                      ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(data.encode()).hexdigest()


class ApprovalStore:
    def __init__(self, path, clock=time.time):
        self.path, self.clock = str(path), clock
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute("CREATE TABLE IF NOT EXISTS approvals (id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, expires REAL NOT NULL, used INTEGER NOT NULL DEFAULT 0)")

    def request(self, job, step, tool, args, policy, ttl):
        if ttl <= 0:
            raise ValueError("Positive TTL required")
        token = secrets.token_urlsafe(24)
        fp = fingerprint(job, step, tool, args, policy)
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute("INSERT INTO approvals(id,fingerprint,expires) VALUES(?,?,?)",
                       (token, fp, self.clock()+ttl))
        return token

    def consume(self, token, job, step, tool, args, policy):
        fp = fingerprint(job, step, tool, args, policy)
        with closing(sqlite3.connect(self.path, timeout=10)) as db, db:
            return self.consume_in(db, token, fp)

    def consume_in(self, db, token, fp):
        """Consume within the caller's transaction; caller owns commit/rollback."""
        result = db.execute("UPDATE approvals SET used=1 WHERE id=? AND fingerprint=? AND expires>? AND used=0",
                            (token, fp, self.clock()))
        return result.rowcount == 1
