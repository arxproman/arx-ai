"""Professional market analysis, calibrated prediction and honest benchmarking.

Design honesty (this is the contract with the owner):
- Indicators are computed ONLY from data up to bar t (no lookahead).
- market_prediction outputs a *calibrated confidence*, not a promise: the
  number is only meaningful together with prediction_benchmark, which
  walk-forward measures the real hit-rate on unseen bars and reports
  baselines. If the benchmark says 58%, the honest accuracy is 58%.
- No system sustains 85%+ directional accuracy on liquid markets; on a
  random walk the benchmark MUST report ~50% — that check is in the tests.
- Paper/simulation only; never live orders.
"""

import logging
import math
import time
from typing import Any

logger = logging.getLogger(__name__)

try:
    from .registry import Tool
    from .market import market_history
except ImportError:  # flat import fallback
    from arx.tools.registry import Tool
    from arx.tools.market import market_history

HONESTY_NOTE = (
    "probability_pct is a heuristic score from weighted signals; real accuracy "
    "is whatever prediction_benchmark measures walk-forward — not a promise"
)


def _schema(properties: dict, required: list) -> dict:
    return {"type": "object", "properties": properties, "required": required}


# ---------------------------------------------------------------------------
# data loading (OHLC from CoinGecko, or provided values/ohlc)
# ---------------------------------------------------------------------------

def _fetch_ohlc(coin: str, days: str) -> list[dict]:
    import json as _json
    import urllib.request

    days = days if days in ("1", "7", "30", "90", "180", "365") else "30"
    url = f"https://api.coingecko.com/api/v3/coins/{coin}/ohlc?vs_currency=usd&days={days}"
    req = urllib.request.Request(url, headers={"User-Agent": "arx-os/1.0"})
    with urllib.request.urlopen(req, timeout=20) as r:
        rows = _json.loads(r.read().decode())
    out = []
    for t, o, h, low, c in rows:
        if all(isinstance(x, (int, float)) for x in (o, h, low, c)) and 0 < low <= min(o, c) <= max(o, c) <= h:
            out.append({"t": t, "open": float(o), "high": float(h), "low": float(low), "close": float(c)})
    if len(out) < 40:
        raise ValueError(f"ohlc series too short ({len(out)}) for analysis")
    return out


def _series(args: dict, *, strict=False) -> tuple[list[dict], str]:
    if isinstance(args.get("ohlc"), list) and len(args["ohlc"]) >= 40:
        rows = []
        for r in args["ohlc"]:
            try:
                if isinstance(r, dict):
                    rows.append({"t": float(r.get("t") or 0), "open": float(r["open"]),
                                 "high": float(r["high"]), "low": float(r["low"]),
                                 "close": float(r["close"])})
                else:
                    rows.append({"t": float(r[0]), "open": float(r[1]), "high": float(r[2]),
                                 "low": float(r[3]), "close": float(r[4])})
            except (TypeError, ValueError, IndexError, KeyError) as exc:
                if strict:
                    raise ValueError("invalid provided OHLC row") from exc
                continue
        if len(rows) >= 40:
            return rows, "provided ohlc"
    coin = str(args.get("coin") or "bitcoin")
    days = str(args.get("days") or "30")
    # Long windows need dense data: the OHLC endpoint's granularity collapses
    # (23 candles for 90d), so >=90d goes straight to full daily closes with
    # synthetic high/low — close-based indicators stay exact, ATR is
    # approximate and the source string says so.
    if days in ("90", "180", "365"):
        hist = market_history({"coin": coin, "days": days, "full": True})
        if not hist.get("error") and len(hist.get("series") or []) >= 60:
            closes = [p["usd"] for p in hist["series"]]
            rows = []
            for i, c in enumerate(closes):
                o = closes[i - 1] if i else c
                rows.append({"t": i, "open": o, "high": max(o, c) * 1.0025,
                             "low": min(o, c) * 0.9975, "close": c})
            return rows, f"coingecko {coin} {days}d daily closes (synthetic h/l)"
    rows = _fetch_ohlc(coin, days)
    if len(rows) < 40:
        hist = market_history({"coin": coin, "days": days, "full": True})
        if hist.get("error") or len(hist.get("series") or []) < 60:
            raise ValueError(f"ohlc series too short ({len(rows)}) and daily fallback failed")
        closes = [p["usd"] for p in hist["series"]]
        rows = []
        for i, c in enumerate(closes):
            o = closes[i - 1] if i else c
            rows.append({"t": i, "open": o, "high": max(o, c) * 1.0025,
                         "low": min(o, c) * 0.9975, "close": c})
        return rows, f"coingecko {coin} daily closes (synthetic h/l)"
    return rows, f"coingecko {coin} {days}d ohlc"


# ---------------------------------------------------------------------------
# indicators (classic definitions)
# ---------------------------------------------------------------------------

def sma(v: list[float], n: int) -> list[float]:
    return [sum(v[i - n + 1 : i + 1]) / n for i in range(n - 1, len(v))]


def ema(v: list[float], n: int) -> list[float]:
    k = 2.0 / (n + 1.0)
    out = [v[0]]
    for x in v[1:]:
        out.append(x * k + out[-1] * (1 - k))
    return out


def macd(closes: list[float], fast=12, slow=26, sig=9) -> dict:
    if len(closes) < slow + sig:
        raise ValueError("series too short for MACD")
    ef, es = ema(closes, fast), ema(closes, slow)
    line = [ef[i] - es[i] for i in range(len(closes))]
    signal = ema(line, sig)
    return {"line": line[-1], "signal": signal[-1], "hist": line[-1] - signal[-1]}


def bollinger(closes: list[float], n=20, k=2.0) -> dict:
    if len(closes) < n:
        raise ValueError("series too short for Bollinger")
    m = sum(closes[-n:]) / n
    var = sum((c - m) ** 2 for c in closes[-n:]) / n
    sd = math.sqrt(var)
    upper, lower = m + k * sd, m - k * sd
    last = closes[-1]
    width = (upper - lower) / m if m else 0.0
    pb = (last - lower) / (upper - lower) if upper > lower else 0.5
    return {"mid": m, "upper": upper, "lower": lower, "pct_b": pb, "bandwidth": width}


def rsi(closes: list[float], n=14) -> float:
    if len(closes) < n + 1:
        raise ValueError("series too short for RSI")
    g = l = 0.0
    for i in range(1, n + 1):
        d = closes[i] - closes[i - 1]
        g += max(d, 0.0)
        l += max(-d, 0.0)
    ag, al = g / n, l / n
    for i in range(n + 1, len(closes)):
        d = closes[i] - closes[i - 1]
        ag = (ag * (n - 1) + max(d, 0.0)) / n
        al = (al * (n - 1) + max(-d, 0.0)) / n
    return 100.0 if al == 0 else 100 - 100 / (1 + ag / al)


def atr(rows: list[dict], n=14) -> float:
    if len(rows) < n + 1:
        raise ValueError("series too short for ATR")
    trs = []
    for i in range(len(rows) - n, len(rows)):
        prev = rows[i - 1]["close"]
        trs.append(max(rows[i]["high"] - rows[i]["low"],
                        abs(rows[i]["high"] - prev),
                        abs(rows[i]["low"] - prev)))
    return sum(trs) / n


def adx(rows: list[dict], n=14) -> dict:
    if len(rows) < 2 * n:
        raise ValueError("series too short for ADX")
    plus, minus, trs = [], [], []
    for i in range(1, len(rows)):
        up = rows[i]["high"] - rows[i - 1]["high"]
        dn = rows[i - 1]["low"] - rows[i]["low"]
        prev = rows[i - 1]["close"]
        tr = max(rows[i]["high"] - rows[i]["low"], abs(rows[i]["high"] - prev), abs(rows[i]["low"] - prev))
        plus.append(up if up > dn and up > 0 else 0.0)
        minus.append(dn if dn > up and dn > 0 else 0.0)
        trs.append(tr)
    sp, sm, st = sum(plus[-n:]), sum(minus[-n:]), sum(trs[-n:])
    pdi = 100 * sp / st if st else 0.0
    mdi = 100 * sm / st if st else 0.0
    dx = 100 * abs(pdi - mdi) / (pdi + mdi) if (pdi + mdi) else 0.0
    # smoothed ADX over the last n DX values (simple average of the tail)
    dxs = []
    for j in range(len(plus) - n + 1, len(plus) + 1):
        p, m, t = sum(plus[j - n : j]), sum(minus[j - n : j]), sum(trs[j - n : j])
        p_ = 100 * p / t if t else 0.0
        m_ = 100 * m / t if t else 0.0
        dxs.append(100 * abs(p_ - m_) / (p_ + m_) if (p_ + m_) else 0.0)
    adx_v = sum(dxs[-n:]) / n if dxs else dx
    return {"adx": adx_v, "plus_di": pdi, "minus_di": mdi}


def stochastic(rows: list[dict], n=14, d=3) -> dict:
    if len(rows) < n + d:
        raise ValueError("series too short for Stochastic")
    ks = []
    for e in range(len(rows) - d, len(rows)):
        window = rows[e - n + 1 : e + 1]
        hh = max(w["high"] for w in window)
        ll = min(w["low"] for w in window)
        ks.append(100 * (rows[e]["close"] - ll) / (hh - ll) if hh > ll else 50.0)
    k = ks[-1]
    dd = sum(ks[-d:]) / d
    return {"k": k, "d": dd}


def roc(closes: list[float], n=10) -> float:
    if len(closes) <= n:
        raise ValueError("series too short for ROC")
    return 100 * (closes[-1] / closes[-1 - n] - 1)


# ---------------------------------------------------------------------------
# signal ensemble
# ---------------------------------------------------------------------------

def _signals(rows: list[dict], fng: int | None) -> tuple[float, list[dict]]:
    closes = [r["close"] for r in rows]
    sig = []
    regime = adx(rows)
    trend_scale = 1.0 if regime["adx"] >= 20 else 0.5  # ranges make trend signals noisy

    s10, s30 = sma(closes, 10), sma(closes, 30)
    sig.append({"name": "SMA 10/30", "state": "bull" if s10[-1] > s30[-1] else "bear", "weight": 2.0 * trend_scale})
    e12, e26 = ema(closes, 12), ema(closes, 26)
    sig.append({"name": "EMA 12/26", "state": "bull" if e12[-1] > e26[-1] else "bear", "weight": 1.5 * trend_scale})
    m = macd(closes)
    sig.append({"name": "MACD hist", "state": "bull" if m["hist"] > 0 else "bear", "weight": 1.5 * trend_scale})
    r = rsi(closes)
    rs = "bull" if r < 30 else "bear" if r > 70 else ("bull" if r > 55 else "bear" if r < 45 else "flat")
    # counter-trend (mean-reversion) signals are unreliable against a strong
    # trend: in a trend regime their weight is halved — a standard practice,
    # not curve fitting (kept symmetric for overbought too).
    contra = 0.5 if trend_scale == 1.0 else 1.0
    r_w = 1.0 if 45 <= r <= 55 else contra
    sig.append({"name": f"RSI {r:.0f}", "state": rs, "weight": r_w})
    b = bollinger(closes)
    bs = "bull" if b["pct_b"] < 0.05 else "bear" if b["pct_b"] > 0.95 else "flat"
    sig.append({"name": f"Bollinger %b {b['pct_b']:.2f}", "state": bs, "weight": contra})
    rc = roc(closes)
    sig.append({"name": f"ROC10 {rc:+.1f}%", "state": "bull" if rc > 0 else "bear", "weight": 1.0})
    st = stochastic(rows)
    ss = "bull" if st["k"] < 20 else "bear" if st["k"] > 80 else ("bull" if st["k"] > st["d"] else "bear")
    sig.append({"name": f"Stoch %K {st['k']:.0f}", "state": ss, "weight": 0.5 * contra})
    if fng is not None:
        fs = "bull" if fng <= 10 else "bear" if fng >= 90 else "flat"
        sig.append({"name": f"FearGreed {fng}", "state": fs, "weight": contra})
    total_w = sum(s["weight"] for s in sig)
    score = sum((1.0 if s["state"] == "bull" else -1.0 if s["state"] == "bear" else 0.0) * s["weight"] for s in sig) / total_w
    return score, [
        {**s, "contribution": round((1.0 if s["state"] == "bull" else -1.0 if s["state"] == "bear" else 0.0) * s["weight"], 2)}
        for s in sig
    ]


def _fng() -> int | None:
    try:
        import json as _json
        import urllib.request

        with urllib.request.urlopen("https://api.alternative.me/fng/?limit=1", timeout=8) as resp:
            return int((_json.loads(resp.read().decode()).get("data") or [{}])[0].get("value", 0))
    except Exception as exc:
        logger.warning("Fear & Greed fetch failed (sentiment layer omitted): %s", exc)
        return None


def market_analysis(args: dict) -> dict:
    rows, source = _series(args)
    closes = [r["close"] for r in rows]
    fng = _fng()
    score, signals = _signals(rows, fng)
    reg = adx(rows)
    return {
        "source": source,
        "bars": len(rows),
        "last_close": closes[-1],
        "observed_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "indicators": {
            "macd": {k: round(v, 4) for k, v in macd(closes).items()},
            "bollinger": {k: round(v, 4) for k, v in bollinger(closes).items()},
            "rsi14": round(rsi(closes), 2),
            "atr14": round(atr(rows), 4),
            "atr_pct_of_price": round(100 * atr(rows) / closes[-1], 3),
            "adx": {k: round(v, 2) for k, v in reg.items()},
            "stochastic": {k: round(v, 2) for k, v in stochastic(rows).items()},
            "roc10_pct": round(roc(closes), 3),
        },
        "regime": "trend" if reg["adx"] >= 20 else "range",
        "signals": signals,
        "score": round(score, 4),
        "sentiment": {"fear_greed": fng},
        "note": HONESTY_NOTE,
    }


def market_prediction(args: dict) -> dict:
    rows, source = _series(args)
    # Keep prediction features identical to the historical evaluation.
    score, signals = _signals(rows, None)
    # Heuristic confidence: full agreement maps to 85%, not 100% —
    # markets are uncertain by nature and the map is deliberately capped
    p = 0.5 + 0.35 * score
    return {
        "source": source,
        "direction": "up" if score > 0 else "down" if score < 0 else "flat",
        "probability_pct": round(p * 100, 1),
        "direction_confidence_pct": round((0.5 + 0.35 * abs(score)) * 100, 1),
        "calibrated": False,
        "score": round(score, 4),
        "signals": signals,
        "regime": "trend" if adx(rows)["adx"] >= 20 else "range",
        "note": HONESTY_NOTE + "; verify with prediction_benchmark for the real hit-rate",
    }


# ---------------------------------------------------------------------------
# walk-forward benchmark (the honest accuracy number)
# ---------------------------------------------------------------------------

def _wilson_interval(right: int, total: int) -> list[float] | None:
    """Approximate 95% binomial interval. Serial dependence can widen uncertainty."""
    if not total:
        return None
    z = 1.959963984540054
    p = right / total
    denominator = 1 + z*z/total
    center = (p + z*z/(2*total)) / denominator
    margin = z * math.sqrt(p*(1-p)/total + z*z/(4*total*total)) / denominator
    return [round(100*max(0, center-margin), 2), round(100*min(1, center+margin), 2)]


def prediction_benchmark(args: dict) -> dict:
    """Evaluate fixed signals on a chronological holdout with disjoint targets."""
    raw_horizon = args.get("horizon", 5)
    if type(raw_horizon) is not int or not 1 <= raw_horizon <= 100:
        raise ValueError("horizon must be an integer from 1 to 100")
    minimum = args.get("min_confidence", 0.5)
    if isinstance(minimum, bool) or not isinstance(minimum, (int, float)) or not math.isfinite(minimum) or not 0.5 <= minimum <= 0.85:
        raise ValueError("min_confidence must be between 0.5 and 0.85")
    horizon = raw_horizon
    if "ohlc" in args:
        supplied = args["ohlc"]
        if not isinstance(supplied, list) or len(supplied) < 40:
            raise ValueError("provided ohlc must contain at least 40 bars")
    rows, source = _series(args, strict=True)
    for i, row in enumerate(rows):
        values = [row[k] for k in ("open", "high", "low", "close")]
        if not all(math.isfinite(v) and v > 0 for v in values) or not (
            row["low"] <= min(row["open"], row["close"]) <= max(row["open"], row["close"]) <= row["high"]
        ):
            raise ValueError(f"invalid OHLC values at bar {i}")
        if not math.isfinite(row["t"]) or (i and row["t"] < rows[i-1]["t"]):
            raise ValueError("bars must be in chronological order")
    warmup = 60
    split = max(warmup + horizon + 1, len(rows) * 7 // 10)
    if len(rows) - split < horizon + 1:
        raise ValueError("not enough bars for a chronological holdout")

    def actual(t):
        delta = rows[t+horizon]["close"] - rows[t]["close"]
        return "up" if delta > 0 else "down" if delta < 0 else "flat"

    # The majority baseline is selected only from targets ending before holdout.
    train = [actual(t) for t in range(warmup, split-horizon, horizon)]
    majority = "up" if train.count("up") >= train.count("down") else "down"
    eligible = right = up_n = down_n = majority_right = 0
    buckets = {k: {"predictions": 0, "right": 0, "confidence_sum": 0.0}
               for k in ("low", "mid", "high")}
    for t in range(split, len(rows)-horizon, horizon):
        # No current sentiment feed is applied to historical predictions.
        score, _ = _signals(rows[:t+1], None)
        direction = "up" if score > 0 else "down" if score < 0 else "flat"
        confidence = 0.5 + 0.35 * abs(score)
        outcome = actual(t)
        eligible += 1
        if direction == "flat" or confidence < minimum:
            continue
        hit = direction == outcome  # unchanged prices count as misses
        right += int(hit)
        up_n += int(outcome == "up")
        down_n += int(outcome == "down")
        majority_right += int(outcome == majority)
        bucket = buckets["high" if confidence >= 0.7 else "mid" if confidence >= 0.6 else "low"]
        bucket["predictions"] += 1
        bucket["right"] += int(hit)
        bucket["confidence_sum"] += confidence
    n = sum(b["predictions"] for b in buckets.values())
    pct = lambda count: round(100*count/n, 2) if n else None
    interval = _wilson_interval(right, n)
    calibration = {}
    for key, bucket in buckets.items():
        count = bucket["predictions"]
        calibration[key] = {
            "predictions": count,
            "hit_pct": round(100*bucket["right"]/count, 2) if count else None,
            "mean_confidence_pct": round(100*bucket["confidence_sum"]/count, 2) if count else None,
        }
    return {
        "source": source, "bars": len(rows), "horizon_bars": horizon,
        "split_bar": split, "training_baseline_samples": len(train),
        "eligible_windows": eligible, "predictions": n,
        "coverage_pct": round(100*n/eligible, 2) if eligible else None,
        "hit_rate_pct": pct(right), "wilson_95_pct": interval,
        "baselines": {
            "always_up_pct": pct(up_n), "always_down_pct": pct(down_n),
            "training_majority_direction": majority,
            "training_majority_pct": pct(majority_right),
            "coin_flip_expected_pct": pct(up_n + down_n) / 2 if n else None,
        },
        "calibration": calibration,
        "target_85": {
            "point_estimate_met": bool(n and right/n >= 0.85),
            "lower_bound_met": bool(n >= 30 and interval and interval[0] >= 85),
            "minimum_samples_for_lower_bound": 30,
        },
        "note": (
            "Fixed signals on the final 30% of bars with non-overlapping target windows. "
            "Baselines use the same selected predictions. Flat outcomes count as misses. "
            "Confidence is a heuristic, not a calibrated probability. Wilson intervals assume "
            "independent outcomes and may understate uncertainty in correlated markets. "
            "Directional accuracy excludes fees, slippage and returns."
        ),
    }


def get_analysis_tools():
    return [
        Tool(
            name="market_analysis",
            description="Full professional analysis of a market (coin/days or provided ohlc): MACD, Bollinger, RSI, ATR, ADX regime, Stochastic, ROC, weighted signal table + Fear&Greed",
            parameters=_schema({"coin": {"type": "string"}, "days": {"type": "string"},
                                "ohlc": {"type": "array"}}, []),
            safe=True,
            run=market_analysis,
        ),
        Tool(
            name="market_prediction",
            description="Heuristic direction score from the weighted signal ensemble (capped at 85%; pair with prediction_benchmark for the measured hit-rate)",
            parameters=_schema({"coin": {"type": "string"}, "days": {"type": "string"},
                                "ohlc": {"type": "array"}}, []),
            safe=True,
            run=market_prediction,
        ),
        Tool(
            name="prediction_benchmark",
            description="Walk-forward, no-lookahead accuracy measurement of the prediction ensemble with always-up/always-down baselines and confidence calibration buckets",
            parameters=_schema({"coin": {"type": "string"}, "days": {"type": "string"},
                                "ohlc": {"type": "array"}, "horizon": {"type": "integer", "minimum": 1, "maximum": 100},
                                "min_confidence": {"type": "number", "minimum": 0.5, "maximum": 0.85}}, []),
            safe=True,
            run=prediction_benchmark,
        ),
    ]
