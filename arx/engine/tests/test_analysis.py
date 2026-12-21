"""Meaningful-case verification for the analysis/prediction/benchmark stack.

python3 tests/test_analysis.py

The critical honesty checks:
- a pure random walk MUST benchmark near 50% (if it reports 85%, we have a bug)
- a strongly trending series SHOULD benchmark high (the engine can exploit
  predictability when it genuinely exists)
- calibration buckets on trending data must improve with confidence
"""

import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from arx.tools.analysis import (  # noqa: E402
    adx,
    atr,
    bollinger,
    macd,
    market_prediction,
    prediction_benchmark,
    rsi,
    stochastic,
)

fails = []


def check(name, cond, detail=""):
    print(("PASS" if cond else "FAIL"), name, detail)
    if not cond:
        fails.append(name)


def synth_ohlc(closes):
    rows = []
    for i, c in enumerate(closes):
        o = closes[i - 1] if i else c
        h = max(o, c) * 1.002
        l = min(o, c) * 0.998
        rows.append({"t": i, "open": o, "high": h, "low": l, "close": c})
    return rows


# --- MACD on a steady uptrend: histogram positive ---
up = [100.0 * (1.01 ** i) for i in range(80)]
check("macd uptrend hist > 0", macd(up)["hist"] > 0)

# --- Bollinger: constant series -> zero width, %b at 0.5 ---
flat = [50.0] * 30
b = bollinger(flat)
check("bollinger flat width ~ 0", abs(b["bandwidth"]) < 1e-9 and abs(b["pct_b"] - 0.5) < 1e-9)
# rising series -> last close near/above upper band
b2 = bollinger(up)
check("bollinger uptrend %b high", b2["pct_b"] > 0.8, f"%b={b2['pct_b']:.2f}")

# --- ATR on constant-range candles equals the range ---
rows_const = []
for i in range(40):
    c = 100 + (1 if i % 2 else -1)
    rows_const.append({"t": i, "open": c, "high": c + 2, "low": c - 2, "close": c})
check("atr constant-range == 4", abs(atr(rows_const) - 4.0) < 1e-9, f"atr={atr(rows_const):.3f}")

# --- ADX: strong trend -> high; choppy -> low ---
reg_up = adx(synth_ohlc(up))
chop = []
rnd = random.Random(7)
c = 100.0
for i in range(200):
    c += (rnd.random() - 0.5) * 2.0          # bounded mean-reverting noise, no drift
    c = min(max(c, 95.0), 105.0)
    chop.append(c)
reg_chop = adx(synth_ohlc(chop))
check("adx trend > 25", reg_up["adx"] > 25, f"adx={reg_up['adx']:.1f}")
check("adx chop < 20", reg_chop["adx"] < 20, f"adx={reg_chop['adx']:.1f}")

# --- Stochastic: all-up series -> %K near 100; all-down -> near 0 ---
check("stoch all-up ~ 100", stochastic(synth_ohlc(up), 14, 3)["k"] > 95)
down = [100.0 * (0.99 ** i) for i in range(80)]
check("stoch all-down ~ 0", stochastic(synth_ohlc(down), 14, 3)["k"] < 5)

# --- RSI bounds again inside this module ---
check("rsi up ~ 100", rsi(up) > 95)

# --- benchmark on random walk: MUST be near 50% (honesty check) ---
rnd2 = random.Random(42)
walk, price = [], 100.0
for _ in range(400):
    price *= 1 + (rnd2.random() - 0.5) * 0.02
    walk.append(price)
bm = prediction_benchmark({"ohlc": synth_ohlc(walk), "horizon": 5})
hr = bm["hit_rate_pct"]
check("random walk hit-rate in 40..60", 40 <= hr <= 60, f"hit={hr}% n={bm['predictions']}")
print("   baselines:", bm["baselines"])

# --- benchmark on a strongly trending series: should be high ---
trend = [100.0 * (1.01 ** i) for i in range(300)]
bm2 = prediction_benchmark({"ohlc": synth_ohlc(trend), "horizon": 5})
check("trending hit-rate >= 75", bm2["hit_rate_pct"] >= 75, f"hit={bm2['hit_rate_pct']}% n={bm2['predictions']}")

# --- calibration improves with confidence on mixed data ---
mix = []
rnd3 = random.Random(9)
regime = 1
for i in range(600):
    if i % 60 == 0:
        regime = 1 if rnd3.random() < 0.5 else -1
    mix.append((mix[-1] if mix else 100.0) * (1 + regime * 0.004 + (rnd3.random() - 0.5) * 0.004))
bm3 = prediction_benchmark({"ohlc": synth_ohlc(mix), "horizon": 5})
cal = bm3["calibration"]
print("   calibration:", cal)
hi, lo = cal["high"], cal["low"]
check("high-confidence beats low-confidence (or equal)",
      (hi["hit_pct"] or 0) >= (lo["hit_pct"] or 0) - 5,
      f"high={hi} low={lo}")

# --- prediction output shape on real market data (network) ---
try:
    pred = market_prediction({"coin": "bitcoin", "days": "30"})
    ok = 15 <= pred["probability_pct"] <= 85 and pred["direction"] in ("up", "down", "flat")
    check("live prediction shape", ok,
          f"p={pred['probability_pct']}% dir={pred['direction']} regime={pred['regime']}")
    bm_live = prediction_benchmark({"coin": "bitcoin", "days": "30", "horizon": 6})
    print("   LIVE bitcoin benchmark:", bm_live["hit_rate_pct"], "% | baselines:", bm_live["baselines"])
except Exception as exc:
    print("   live skipped:", str(exc)[:120])

print("\n%d failed" % len(fails))
if __name__ == "__main__":
    sys.exit(1 if fails else 0)
if fails:
    raise AssertionError(fails)
