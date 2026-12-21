"""Daily paper-only runner. Preserve successful markets on partial failures."""
from datetime import datetime, timezone
import json
from pathlib import Path
import tempfile

from .strategy_lab import PAIRS, benchmark


def run(directory=None):
    directory = directory or Path.home()/".local/state/arx/forecasts/reports"
    directory.mkdir(mode=0o700,parents=True,exist_ok=True)
    failed = False
    for coin,pair in PAIRS.items():
        try:
            report = benchmark(coin)
            forward = report.get("forward") or {}
            if not forward.get("saved") or forward["day"] != report["signal_day"]:
                raise ValueError("Missing or stale forecast")
            report["generated_at"] = datetime.now(timezone.utc).isoformat()
            destination = directory / (forward["day"]+"-"+pair+".json")
            with tempfile.NamedTemporaryFile(mode="w",dir=directory,delete=False) as out:
                json.dump(report,out,indent=2,allow_nan=False)
            Path(out.name).replace(destination)
            print(pair,forward["day"],"saved",forward["settled"],"settled")
        except Exception as error:
            failed = True
            print(pair,"failed",type(error).__name__)
    return int(failed)


if __name__ == "__main__":
    raise SystemExit(run())
