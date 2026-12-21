"""Track per-job inference budgets in integer microdollars."""
import sqlite3


class BudgetExceeded(Exception):
    pass


class Budget:
    def __init__(self, path):
        self.path = str(path)
        with sqlite3.connect(self.path) as db:
            db.execute("CREATE TABLE IF NOT EXISTS budgets (job TEXT PRIMARY KEY, cap INTEGER NOT NULL, spent INTEGER NOT NULL DEFAULT 0)")
            db.execute("CREATE TABLE IF NOT EXISTS reservations (id TEXT PRIMARY KEY, job TEXT NOT NULL, amount INTEGER NOT NULL, settled INTEGER NOT NULL DEFAULT 0)")

    def create(self, job, cap):
        if type(cap) is not int or cap < 0:
            raise ValueError("Nonnegative integer cap required")
        with sqlite3.connect(self.path) as db:
            db.execute("INSERT INTO budgets(job,cap) VALUES(?,?)",(job,cap))

    def reserve(self, job, key, amount):
        if type(amount) is not int or amount < 0:
            raise ValueError("Nonnegative integer amount required")
        with sqlite3.connect(self.path,timeout=10) as db:
            db.execute("BEGIN IMMEDIATE")
            row=db.execute("SELECT cap,spent FROM budgets WHERE job=?",(job,)).fetchone()
            if not row:
                raise KeyError(job)
            pending=db.execute("SELECT COALESCE(SUM(amount),0) FROM reservations WHERE job=? AND settled=0",(job,)).fetchone()[0]
            if row[1]+pending+amount > row[0]:
                raise BudgetExceeded(job)
            db.execute("INSERT INTO reservations(id,job,amount) VALUES(?,?,?)",(key,job,amount))

    def settle(self, key, actual):
        if type(actual) is not int or actual < 0:
            raise ValueError("Nonnegative integer cost required")
        with sqlite3.connect(self.path,timeout=10) as db:
            db.execute("BEGIN IMMEDIATE")
            row=db.execute("SELECT job,amount,settled FROM reservations WHERE id=?",(key,)).fetchone()
            if not row or row[2]:
                raise ValueError("Reservation missing or settled")
            if actual > row[1]:
                raise BudgetExceeded("Actual cost exceeds reservation")
            db.execute("UPDATE budgets SET spent=spent+? WHERE job=?",(actual,row[0]))
            db.execute("UPDATE reservations SET settled=1 WHERE id=?",(key,))
