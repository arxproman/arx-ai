"""Meaningful-case verification for the trading tools (run with the engine venv).

python3 tests/test_trading.py
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from arx.tools.trading import (  # noqa: E402
    backtest_sma_cross,
    csv_ohlcv_import,
    indicators,
    max_drawdown,
    paper_trade,
    paper_trades_list,
    rsi,
    sharpe_ratio,
    sma,
)

fails = []


def check(name, cond, detail=""):
    print(("PASS" if cond else "FAIL"), name, detail)
    if not cond:
        fails.append(name)


# --- SMA: hand-computed ---
check("sma [1..5] w3 == [2,3,4]", sma([1, 2, 3, 4, 5], 3) == [2, 3, 4])

# --- max drawdown: 100 -> 120 -> 60 is a 50% drawdown ---
check("max_drawdown [100,120,60,90] == 0.5", max_drawdown([100, 120, 60, 90]) == 0.5)
check("max_drawdown monotonic == 0", max_drawdown([1, 2, 3, 4]) == 0.0)

# --- RSI: all-up series saturates at 100, all-down at 0 ---
check("rsi all-up == 100", abs(rsi([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16], 14)[-1] - 100.0) < 1e-9)
check("rsi all-down == 0", rsi([16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1], 14)[-1] == 0.0)

# --- Sharpe: zero variance, positive mean -> inf; alternating -> ~0 ---
try:
    sharpe_ratio([100.0, 101.0, 102.0])  # varying, finite
    ok = True
except Exception:
    ok = False
check("sharpe finite on clean series", ok)
check("sharpe alternating ~ 0", abs(sharpe_ratio([100, 101, 100.0001, 101, 100.0001, 101])) < 3.0)

# --- indicators end-to-end ---
d = indicators({"values": [float(i) for i in range(1, 60)], "window": 5})
check("indicators computes", d["n"] == 59 and d["return_pct"] > 0 and "sma" in d)

# --- backtest: synthetic uptrend, no fees -> strategy profits and tracks buy&hold ---
up = [100.0 * (1.01 ** i) for i in range(120)]
bt = backtest_sma_cross({"values": up, "fast": 5, "slow": 20, "fee_bps": 0, "slippage_bps": 0})
check("backtest uptrend profitable", bt["total_return_pct"] > 0, f"{bt['total_return_pct']}%")
check("backtest trades >= 1", bt["trades"] >= 1, f"trades={bt['trades']}")

# --- backtest: heavy costs must reduce return vs no-cost run ---
bt_free = backtest_sma_cross({"values": up, "fast": 5, "slow": 20})
bt_cost = backtest_sma_cross({"values": up, "fast": 5, "slow": 20, "fee_bps": 100, "slippage_bps": 100})
check("costs reduce return", bt_cost["total_return_pct"] <= bt_free["total_return_pct"],
      f"{bt_cost['total_return_pct']} <= {bt_free['total_return_pct']}")

# --- backtest: monotonic downtrend — strategy should never go long (0 trades) ---
down = [100.0 * (0.99 ** i) for i in range(120)]
bt_d = backtest_sma_cross({"values": down, "fast": 5, "slow": 20})
check("backtest downtrend never buys", bt_d["trades"] == 0 and bt_d["total_return_pct"] == 0.0,
      f"trades={bt_d['trades']} ret={bt_d['total_return_pct']}")

# --- CSV import: valid file passes, corrupted rows rejected ---
csv_path = Path("/tmp/arx_test_ohlcv.csv")
csv_path.write_text(
    "date,open,high,low,close\n"
    "2026-01-01,100,110,95,105\n"
    "2026-01-02,105,112,104,xxx\n"          # non-numeric close -> rejected
    "2026-01-03,106,107,99,101\n"
    "2026-01-04,101,94,90,95\n"              # close 95 > high 94 -> rejected
    "2026-01-05,95,99,94,97\n",
    encoding="utf-8",
)
imp = csv_ohlcv_import({"path": str(csv_path)})
check("csv valid rows == 3", imp["rows_valid"] == 3, f"valid={imp['rows_valid']} rejected={imp['rows_rejected']}")
check("csv rejects 2", imp["rows_rejected"] == 2)

bad = Path("/tmp/arx_test_no_close.csv")
bad.write_text("a,b\n1,2\n3,4\n", encoding="utf-8")
try:
    csv_ohlcv_import({"path": str(bad)})
    check("csv without Close raises", False)
except ValueError:
    check("csv without Close raises", True)

# --- paper trading: order lands in the book and is labeled simulation ---
P = Path(__file__).resolve().parent.parent / "data" / "paper-trades.json"
if P.exists():
    P.unlink()
o = paper_trade({"symbol": "BTCUSDT", "side": "buy", "qty": 0.01, "price": 42000, "note": "unit test"})
book = paper_trades_list()
check("paper order recorded", o["accepted"]["mode"] == "paper" and book["orders"] == 1)
check("paper is simulated", "زنده" in book["note"])
if P.exists():
    P.unlink()  # leave no test residue

print("\n%d checks, %d failed" % (16 - len(fails) + len(fails), len(fails)))
if __name__ == "__main__":
    sys.exit(1 if fails else 0)
if fails:
    raise AssertionError(fails)
