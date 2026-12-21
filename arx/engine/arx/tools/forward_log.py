"""One immutable prediction per market and future UTC session."""
from contextlib import closing
from datetime import datetime, timezone
import json
from pathlib import Path
import sqlite3

DAY = 86400


def record(report, bars, now, directory=None):
    directory = directory or Path.home()/".local/state/arx/forecasts"
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    pair = report["pair"]
    today = int(now)//DAY*DAY
    target = today+DAY
    calls = {name:row["signal"] for name,row in report["results"].items()}
    with closing(sqlite3.connect(directory/"daily-v1.sqlite")) as db, db:
        db.execute("""CREATE TABLE IF NOT EXISTS forecasts(
          pair TEXT, target INTEGER, created INTEGER, digest TEXT, calls TEXT, actual INTEGER,
          PRIMARY KEY(pair,target), CHECK(created < target))""")
        # Separate the revised two-day models from alpha 4 without rewriting
        # any old prediction. Both versions settle against the same candles.
        db.execute("""CREATE TABLE IF NOT EXISTS forecasts_v2(
          pair TEXT, target INTEGER, created INTEGER, digest TEXT, calls TEXT, actual INTEGER,
          PRIMARY KEY(pair,target), CHECK(created < target))""")
        db.executemany("UPDATE forecasts SET actual=? WHERE pair=? AND target=? AND actual IS NULL",
                       [((c>o)-(c<o),pair,t) for t,o,_,_,c in bars if t<today])
        if bars[-1][0] == today-DAY:
            db.execute("INSERT OR IGNORE INTO forecasts_v2 VALUES(?,?,?,?,?,NULL)",
                       (pair,target,int(now),report["sha256"],json.dumps(calls)))
        pending = {t for t, in db.execute(
            "SELECT target FROM forecasts_v2 WHERE pair=? AND actual IS NULL AND target<?",(pair,today))}
        for t,o,_,_,c in bars:
            if t in pending:
                db.execute("UPDATE forecasts_v2 SET actual=? WHERE pair=? AND target=? AND actual IS NULL",
                           ((c>o)-(c<o),pair,t))
        stats = {key:dict(n=0,hits=0) for key in calls}
        settled = 0
        saved = None
        for t,raw,actual in db.execute("SELECT target,calls,actual FROM forecasts_v2 WHERE pair=?",(pair,)):
            if t == target:
                saved = json.loads(raw)
            if actual is None:
                continue
            settled += 1
            for key,side in json.loads(raw).items():
                if side and key in stats:
                    stats[key]["n"] += 1
                    stats[key]["hits"] += int(side == actual)
        return dict(day=datetime.fromtimestamp(target,timezone.utc).date().isoformat(),
                    saved=saved,settled=settled,stats=stats)
