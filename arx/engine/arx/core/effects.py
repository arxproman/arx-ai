"""Track dispatch uncertainty across crashes. External tools must honor keys."""
import sqlite3
from contextlib import closing
import secrets
from .job_store import Conflict


class EffectUnknown(Exception):
    pass


class Effects:
    def __init__(self, path):
        self.path = str(path)
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            db.execute("CREATE TABLE IF NOT EXISTS effects (key TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, state TEXT NOT NULL, result TEXT)")
            columns = {row[1] for row in db.execute("PRAGMA table_info(effects)")}
            for name, kind in (("reservation", "TEXT"), ("owner", "TEXT"),
                               ("epoch", "INTEGER"), ("idempotent", "INTEGER NOT NULL DEFAULT 0")):
                if name not in columns:
                    db.execute(f"ALTER TABLE effects ADD COLUMN {name} {kind}")

    def begin(self, key, fingerprint, idempotent=False):
        with closing(sqlite3.connect(self.path, timeout=10)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            row=db.execute("SELECT fingerprint,state,result,reservation,idempotent FROM effects WHERE key=?",(key,)).fetchone()
            if row:
                if row[0] != fingerprint:
                    raise ValueError("Key reused with different arguments")
                if row[1] == "done":
                    return False, row[2]
                if row[3] is not None:
                    raise Conflict("Fenced dispatch requires a current job lease")
                if not idempotent or not row[4]:
                    raise EffectUnknown("Previous dispatch may have taken effect")
                return True, None
            db.execute("INSERT INTO effects(key,fingerprint,state,result,idempotent) VALUES(?,?,'pending',NULL,?)",
                       (key, fingerprint, int(idempotent)))
            return True, None

    def reserve_in(self, db, key, fingerprint, owner, epoch, idempotent):
        """Caller must validate the job lease in this same transaction.

        Pending attempts in the same epoch cannot overlap. Recovery in a new
        epoch needs a key-honoring idempotent tool and a fresh approval.
        """
        row = db.execute(
            "SELECT fingerprint,state,result,epoch,idempotent FROM effects WHERE key=?", (key,)).fetchone()
        if row:
            if row[0] != fingerprint:
                raise ValueError("Key reused with different arguments")
            if row[1] == "done":
                return None, row[2]
            if not idempotent or not row[4]:
                raise EffectUnknown("Previous dispatch may have taken effect")
            if row[3] is not None and row[3] >= epoch:
                raise Conflict("Dispatch already reserved in this lease")
        reservation = secrets.token_urlsafe(24)
        db.execute(
            "INSERT INTO effects(key,fingerprint,state,result,reservation,owner,epoch,idempotent) "
            "VALUES(?,?,'pending',NULL,?,?,?,?) ON CONFLICT(key) DO UPDATE SET "
            "reservation=excluded.reservation,owner=excluded.owner,epoch=excluded.epoch",
            (key, fingerprint, reservation, owner, epoch, int(idempotent)))
        return reservation, None

    def finish(self, key, result, reservation=None):
        with closing(sqlite3.connect(self.path)) as db, db:
            updated = db.execute(
                "UPDATE effects SET state='done',result=? WHERE key=? "
                "AND state='pending' AND reservation IS ?", (result, key, reservation))
            if updated.rowcount != 1:
                raise Conflict("Effect reservation replaced or already finished")
