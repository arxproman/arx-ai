"""Exercise dispatch ordering with separate connections and actual threads."""
import json
import sqlite3
from contextlib import closing
import tempfile
import threading
import subprocess
import sys
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

from arx.core.effects import Effects, EffectUnknown
from arx.core.job_approvals import ApprovalStore
from arx.core.job_executor import JobExecutor
from arx.core.job_store import Conflict, JobStore
from arx.core.jobs import Job, JobStatus


class DispatchTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / "jobs.db"
        self.now = 0
        self.jobs = JobStore(self.path, lambda: self.now)
        self.approvals = ApprovalStore(self.path, lambda: self.now)
        self.effects = Effects(self.path)
        self.job = Job("j", self.tmp.name, {}, allowed_tools=("write",), deadline=100)
        self.jobs.create(self.job)
        self.epoch = self.jobs.claim("j", "a", 10)
        self.jobs.save(self.job.transition(JobStatus.RUNNING), 0, "a", self.epoch)
        self.calls = []
        self.executor = JobExecutor(self.jobs, self.approvals, self.effects,
                                    {"write": (self.tool, False)})

    def tool(self, args, key):
        self.calls.append(key)
        return {"written": True}

    def token(self, args=None):
        return self.approvals.request("j", "s", "write", args or {}, "v1", 200)

    def dispatch(self, token=None, owner="a", epoch=None, args=None):
        return self.executor.dispatch("j", "s", "c", "write", args or {}, "v1",
                                      token or self.token(args), owner=owner,
                                      epoch=self.epoch if epoch is None else epoch)

    def used(self, token):
        with closing(sqlite3.connect(self.path)) as db, db:
            return db.execute("SELECT used FROM approvals WHERE id=?", (token,)).fetchone()[0]

    def effect(self):
        with closing(sqlite3.connect(self.path)) as db, db:
            return db.execute("SELECT state,result FROM effects").fetchone()

    def test_cancel_before_reservation_preserves_approval(self):
        token = self.token()
        self.jobs.request_cancel("j")
        with self.assertRaises(PermissionError):
            self.dispatch(token)
        self.assertEqual(self.used(token), 0)
        self.assertIsNone(self.effect())
        self.assertEqual(self.calls, [])

    def test_expired_replaced_released_and_missing_lease(self):
        token = self.token()
        self.now = 10
        with self.assertRaises(Conflict):
            self.dispatch(token)
        epoch = self.jobs.claim("j", "b", 10)
        with self.assertRaises(Conflict):
            self.dispatch(token)
        self.jobs.release("j", "b", epoch)
        with self.assertRaises(Conflict):
            self.dispatch(token, owner="b", epoch=epoch)
        with self.assertRaises(Conflict):
            self.dispatch(token, owner=None, epoch=epoch)
        self.assertEqual(self.used(token), 0)
        self.assertEqual(self.calls, [])

    def test_deadline_and_scope_are_checked_in_transaction(self):
        self.jobs.renew("j", "a", self.epoch, 200)
        self.now = 100
        with self.assertRaisesRegex(PermissionError, "Deadline"):
            self.dispatch()
        self.now = 0
        with self.assertRaisesRegex(PermissionError, "Tool not allowed"):
            self.executor.dispatch("j", "s", "c", "other", {}, "v1", self.token(),
                                   owner="a", epoch=self.epoch)
        self.assertEqual(self.calls, [])

    def test_cancel_after_reservation_records_result_and_blocks_next_call(self):
        entered, release = threading.Event(), threading.Event()

        def tool(args, key):
            entered.set()
            self.assertTrue(release.wait(5))
            return self.tool(args, key)

        self.executor.tools["write"] = (tool, False)
        with ThreadPoolExecutor() as pool:
            future = pool.submit(self.dispatch)
            try:
                self.assertTrue(entered.wait(5))
                self.jobs.request_cancel("j")
            finally:
                release.set()
            self.assertEqual(future.result(timeout=5), {"written": True})
        self.assertEqual(self.effect()[0], "done")
        with self.assertRaises(PermissionError):
            self.dispatch()
        job, version = self.jobs.get("j")
        with self.assertRaises(Conflict):
            self.jobs.save(job.transition(JobStatus.COMPLETED), version, "a", self.epoch)
        self.jobs.save(job.transition(JobStatus.CANCELLED), version, "a", self.epoch)
        self.assertEqual(len(self.calls), 1)

    def test_two_same_epoch_attempts_cannot_overlap_even_if_idempotent(self):
        entered, release = threading.Event(), threading.Event()

        def tool(args, key):
            entered.set()
            self.assertTrue(release.wait(5))
            return self.tool(args, key)

        self.executor.tools["write"] = (tool, True)
        with ThreadPoolExecutor() as pool:
            future = pool.submit(self.dispatch)
            try:
                self.assertTrue(entered.wait(5))
                token = self.token()
                with self.assertRaises(Conflict):
                    self.dispatch(token)
                self.assertEqual(self.used(token), 0)
            finally:
                release.set()
            future.result(timeout=5)
        self.assertEqual(len(self.calls), 1)

    def test_concurrent_cancel_and_reserve_have_one_defined_order(self):
        for _ in range(10):
            # Each iteration gets an independent database and worker lease.
            case = DispatchTests()
            case.setUp()
            try:
                gate = threading.Barrier(2)
                def invoke():
                    gate.wait(timeout=5)
                    try:
                        return case.dispatch()
                    except PermissionError:
                        return "cancelled"
                def cancel():
                    gate.wait(timeout=5)
                    case.jobs.request_cancel("j")
                with ThreadPoolExecutor() as pool:
                    run, stop = pool.submit(invoke), pool.submit(cancel)
                    result = run.result(timeout=5)
                    stop.result(timeout=5)
                self.assertEqual(len(case.calls), 0 if result == "cancelled" else 1)
                with self.assertRaises(PermissionError):
                    case.dispatch()
            finally:
                case.doCleanups()

    def test_crash_before_invoke_and_after_invoke_never_repeat_unsafe_effect(self):
        for after in (False, True):
            with self.subTest(after=after):
                case = DispatchTests()
                case.setUp()
                try:
                    def crash(args, key):
                        if after:
                            case.tool(args, key)
                        raise RuntimeError("simulated process loss")
                    case.executor.tools["write"] = (crash, False)
                    with self.assertRaises(RuntimeError):
                        case.dispatch()
                    self.assertEqual(case.effect(), ("pending", None))
                    case.now = 10
                    epoch = case.jobs.claim("j", "b", 10)
                    case.effects = Effects(case.path)
                    case.executor = JobExecutor(case.jobs, case.approvals, case.effects,
                                                {"write": (case.tool, False)})
                    token = case.token()
                    with self.assertRaises(EffectUnknown):
                        case.dispatch(token, owner="b", epoch=epoch)
                    self.assertEqual(case.used(token), 0)
                    self.assertEqual(len(case.calls), int(after))
                finally:
                    case.doCleanups()

    def test_idempotent_recovery_and_stale_completion_fencing(self):
        entered, release = threading.Event(), threading.Event()
        observations = {}
        def tool(args, key):
            observations.setdefault(key, {"written": True})
            if threading.current_thread() is not threading.main_thread():
                entered.set()
                self.assertTrue(release.wait(5))
            return observations[key]
        self.executor.tools["write"] = (tool, True)
        with ThreadPoolExecutor() as pool:
            old = pool.submit(self.dispatch)
            try:
                self.assertTrue(entered.wait(5))
                self.now = 10
                epoch = self.jobs.claim("j", "b", 10)
                self.assertEqual(self.dispatch(owner="b", epoch=epoch), {"written": True})
            finally:
                release.set()
            with self.assertRaises(Conflict):
                old.result(timeout=5)
        self.assertEqual(len(observations), 1)
        self.assertEqual(self.effect(), ("done", json.dumps({"written": True})))

    def test_done_replay_and_changed_arguments(self):
        self.dispatch()
        self.assertEqual(self.dispatch(), {"written": True})
        token = self.token({"changed": True})
        with self.assertRaises(ValueError):
            self.dispatch(token, args={"changed": True})
        self.assertEqual(self.used(token), 0)
        self.assertEqual(len(self.calls), 1)

    def test_transaction_failure_rolls_back_approval_and_reservation(self):
        token = self.token()
        reserve = self.effects.reserve_in
        def fail(*args):
            reserve(*args)
            raise RuntimeError("crash before commit")
        with patch.object(self.effects, "reserve_in", fail):
            with self.assertRaises(RuntimeError):
                self.dispatch(token)
        self.assertEqual(self.used(token), 0)
        self.assertIsNone(self.effect())
        self.dispatch(token)
        self.assertEqual(len(self.calls), 1)

    def test_shared_database_required(self):
        with self.assertRaises(ValueError):
            JobExecutor(self.jobs, ApprovalStore(Path(self.tmp.name) / "other"),
                        self.effects, {})

    def test_original_idempotency_cannot_be_upgraded_for_pending_effect(self):
        def crash(args, key):
            raise RuntimeError("unknown")
        self.executor.tools["write"] = (crash, False)
        with self.assertRaises(RuntimeError):
            self.dispatch()
        self.now = 10
        epoch = self.jobs.claim("j", "b", 10)
        self.executor.tools["write"] = (self.tool, True)
        with self.assertRaises(EffectUnknown):
            self.dispatch(owner="b", epoch=epoch)
        self.assertEqual(self.calls, [])

    def test_legacy_pending_migration_fails_closed(self):
        path = Path(self.tmp.name) / "legacy.db"
        with closing(sqlite3.connect(path)) as db, db:
            db.execute("CREATE TABLE effects (key TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, state TEXT NOT NULL, result TEXT)")
            db.execute("INSERT INTO effects VALUES('key','fp','pending',NULL)")
        effects = Effects(path)
        with self.assertRaises(EffectUnknown):
            effects.begin("key", "fp", True)
        with closing(sqlite3.connect(path)) as db, db:
            with self.assertRaises(EffectUnknown):
                effects.reserve_in(db, "key", "fp", "new", 2, True)

    def test_process_exit_before_and_after_external_write(self):
        script = '''
import os, sys
from pathlib import Path
from arx.core.job_store import JobStore
from arx.core.job_approvals import ApprovalStore
from arx.core.effects import Effects
from arx.core.job_executor import JobExecutor
path, token, artifact, after = sys.argv[1:]
def crash(args, key):
    if after == "yes":
        Path(artifact).write_text("one external write")
    os._exit(23)
JobExecutor(JobStore(path, lambda: 0), ApprovalStore(path, lambda: 0),
            Effects(path), {"write": (crash, False)}).dispatch(
    "j", "s", "c", "write", {}, "v1", token, owner="a", epoch=1)
'''
        for after in (False, True):
            with self.subTest(after=after):
                case = DispatchTests()
                case.setUp()
                try:
                    artifact = Path(case.tmp.name) / "effect.txt"
                    result = subprocess.run([sys.executable, "-c", script, str(case.path),
                                             case.token(), str(artifact), "yes" if after else "no"],
                                            timeout=10, capture_output=True, text=True)
                    self.assertEqual(result.returncode, 23, result.stderr)
                    self.assertEqual(artifact.exists(), after)
                    self.assertEqual(case.effect(), ("pending", None))
                    case.now = 10
                    epoch = case.jobs.claim("j", "b", 10)
                    with self.assertRaises(EffectUnknown):
                        case.dispatch(owner="b", epoch=epoch)
                    self.assertEqual(case.calls, [])
                finally:
                    case.doCleanups()

    def test_argument_snapshot_survives_caller_mutation(self):
        args = {"nested": [1]}
        token = self.token(args)
        consume = self.approvals.consume_in
        def mutate(*params):
            args["nested"].append(2)
            return consume(*params)
        self.executor.tools["write"] = (lambda received, key: received, False)
        with patch.object(self.approvals, "consume_in", mutate):
            self.assertEqual(self.dispatch(token, args=args), {"nested": [1]})


if __name__ == "__main__":
    unittest.main()
