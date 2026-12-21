"""Professional quant tools (local math, paper only — never live orders).

Deterministic, no lookahead: SMA-cross signals are computed on closes up to
bar t and executed at the NEXT bar's close adjusted for slippage; fees apply
per position change. All results carry an honest "paper simulation" label.

Data sources: explicit numeric series (validated CSV from MetaTrader 5 /
TradingView exports or UI) or CoinGecko daily closes via market_history.
"""

import json
import math
import os
import time
from pathlib import Path
from typing import Any

try:
    from .registry import Tool
except ImportError:  # flat import fallback
    from arx.tools.registry import Tool

PAPER_FILE = Path(__file__).resolve().parent.parent.parent / "data" / "paper-trades.json"
MAX_VALUES = 200_000
PAPER_NOTE = "شبیهسازی کاغذی؛ سفارش زنده و انتقال پول وجود ندارد."

DISCLAIMER = (
    "paper simulation on supplied/fetched data; not financial advice; "
    "costs modelled as fee_bps + slippage_bps per side"
)


def _schema(properties: dict, required: list) -> dict:
    return {"type": "object", "properties": properties, "required": required}


def _clean_values(values) -> list[float]:
    if not isinstance(values, list):
        raise ValueError("values must be a list of numbers")
    if not 2 <= len(values) <= MAX_VALUES:
        raise ValueError("values needs between 2 and %d points" % MAX_VALUES)
    out = []
    for v in values:
        if isinstance(v, bool) or not isinstance(v, (int, float)):
            raise ValueError("values must be numbers")
        v = float(v)
        if not math.isfinite(v) or v <= 0:
            raise ValueError("values must be positive finite numbers")
        out.append(v)
    return out


# ---------------------------------------------------------------------------
# indicators
# ---------------------------------------------------------------------------

def sma(values: list[float], window: int) -> list[float]:
    if window < 1 or window > len(values):
        raise ValueError("window out of range")
    out = []
    for i in range(window - 1, len(values)):
        out.append(round(sum(values[i - window + 1 : i + 1]) / window, 8))
    return out


def ema(values: list[float], window: int) -> list[float]:
    if window < 1 or window > len(values):
        raise ValueError("window out of range")
    k = 2.0 / (window + 1.0)
    out = [values[0]]
    for v in values[1:]:
        out.append(round(v * k + out[-1] * (1 - k), 8))
    return out


def rsi(values: list[float], window: int = 14) -> list[float]:
    if window < 1 or window >= len(values):
        raise ValueError("window out of range")
    gains = losses = 0.0
    for i in range(1, window + 1):
        d = values[i] - values[i - 1]
        gains += max(d, 0.0)
        losses += max(-d, 0.0)
    ag, al = gains / window, losses / window
    out = []
    for i in range(window, len(values)):
        if al == 0:
            out.append(100.0)
        else:
            rs = ag / al
            out.append(round(100 - 100 / (1 + rs), 4))
        if i + 1 < len(values):
            d = values[i + 1] - values[i]
            ag = (ag * (window - 1) + max(d, 0.0)) / window
            al = (al * (window - 1) + max(-d, 0.0)) / window
    return out


def max_drawdown(values: list[float]) -> float:
    """Peak-to-trough fraction (0..1) of the equity/price path."""
    peak = -1.0
    dd = 0.0
    for v in values:
        peak = max(peak, v)
        dd = max(dd, 1.0 - v / peak)
    return round(dd, 6)


def sharpe_ratio(values: list[float], periods: int = 252) -> float:
    """Annualized Sharpe of simple returns (risk-free = 0)."""
    rets = [values[i + 1] / values[i] - 1 for i in range(len(values) - 1)]
    if len(rets) < 2:
        raise ValueError("need >= 3 points")
    mean = sum(rets) / len(rets)
    var = sum((r - mean) ** 2 for r in rets) / (len(rets) - 1)
    sd = math.sqrt(var)
    if sd == 0:
        return 0.0 if mean == 0 else (math.inf if mean > 0 else -math.inf)
    return round(mean / sd * math.sqrt(periods), 4)


def indicators(args: dict) -> dict:
    values = _clean_values(args.get("values"))
    window = int(args.get("window") or 14)
    out: dict[str, Any] = {
        "n": len(values),
        "last": values[-1],
        "return_pct": round((values[-1] / values[0] - 1) * 100, 4),
        "max_drawdown_pct": round(max_drawdown(values) * 100, 4),
    }
    if len(values) >= window:
        s = sma(values, window)
        e = ema(values, window)
        out["sma"] = {"window": window, "last": s[-1]}
        out["ema"] = {"window": window, "last": e[-1]}
    if len(values) >= window + 1:
        r = rsi(values, window)
        out["rsi"] = {"window": window, "last": r[-1]}
    try:
        out["sharpe_annualized"] = sharpe_ratio(values)
    except ValueError:
        pass
    out["note"] = DISCLAIMER
    return out


# ---------------------------------------------------------------------------
# validated CSV import (MetaTrader 5 / TradingView exports)
# ---------------------------------------------------------------------------

def csv_ohlcv_import(args: dict) -> dict:
    path = str(args.get("path") or "").strip()
    if not path:
        raise ValueError("path required")
    p = Path(path).expanduser()
    if not p.is_file():
        raise ValueError(f"file not found: {p}")
    if p.stat().st_size > 8_000_000:
        raise ValueError("file too large (>8MB)")
    text = p.read_text(encoding="utf-8-sig", errors="replace").strip()
    lines = [ln for ln in text.splitlines() if ln.strip()]
    if len(lines) < 3:
        raise ValueError("need a header plus at least 2 rows")
    header = lines[0].lower()
    sep = "\t" if "\t" in header else ";" if ";" in header else ","
    cols = [c.strip().strip('"') for c in lines[0].split(sep)]
    idx = {name: i for i, name in enumerate(cols)}
    if "close" not in idx:
        raise ValueError("a Close column is required")
    rows, bad = [], 0
    for ln in lines[1:]:
        parts = [x.strip().strip('"') for x in ln.split(sep)]
        if len(parts) < len(cols):
            bad += 1
            continue
        try:
            row = {name: parts[i] for name, i in idx.items()}
            close = float(row["close"].replace(" ", ""))
            o = float(row["open"].replace(" ", "")) if "open" in idx and row.get("open") else None
            h = float(row["high"].replace(" ", "")) if "high" in idx and row.get("high") else None
            l = float(row["low"].replace(" ", "")) if "low" in idx and row.get("low") else None
        except ValueError:
            bad += 1
            continue
        if close <= 0 or not math.isfinite(close):
            bad += 1
            continue
        if h is not None and l is not None and (h < l or close > h or close < l):
            bad += 1
            continue
        rows.append({"date": row.get(idx.get("date", -1), "") if "date" in idx else row.get("time", ""), "close": close, "open": o, "high": h, "low": l})
    if len(rows) < 2:
        raise ValueError("no valid rows after validation")
    closes = [r["close"] for r in rows]
    return {
        "file": str(p),
        "rows_valid": len(rows),
        "rows_rejected": bad,
        "columns": cols,
        "first_close": closes[0],
        "last_close": closes[-1],
        "return_pct": round((closes[-1] / closes[0] - 1) * 100, 4),
        "max_drawdown_pct": round(max_drawdown(closes) * 100, 4),
        "note": "validated import; use the exported values for indicators/backtest",
    }


# ---------------------------------------------------------------------------
# reproducible SMA-cross backtest with costs and slippage
# ---------------------------------------------------------------------------

def backtest_sma_cross(args: dict) -> dict:
    fast = int(args.get("fast") or 10)
    slow = int(args.get("slow") or 30)
    if fast < 1 or slow <= fast:
        raise ValueError("need 1 <= fast < slow")
    fee_bps = float(args.get("fee_bps") or 0.0)
    slip_bps = float(args.get("slippage_bps") or 0.0)
    if fee_bps < 0 or slip_bps < 0 or fee_bps > 1000 or slip_bps > 1000:
        raise ValueError("fee/slippage bps must be 0..1000")

    if args.get("values"):
        closes = _clean_values(args.get("values"))
        source = "provided series"
    else:
        from .market import market_history

        hist = market_history({"coin": args.get("coin") or "bitcoin", "days": args.get("days") or "90", "full": True})
        if hist.get("error"):
            raise ValueError(str(hist["error"]))
        closes = [p["usd"] for p in hist["series"]]
        source = f"coingecko {hist['coin']} {hist['days']}d daily closes"
    if len(closes) < slow + 2:
        raise ValueError(f"series too short ({len(closes)}) for SMA {fast}/{slow}")

    f = sma(closes, fast)
    s = sma(closes, slow)
    # per-bar signal: f[j] aligns with closes[j+fast-1], s[j] with closes[j+slow-1]
    sig = [False] * len(closes)
    for b in range(slow - 1, len(closes)):
        sig[b] = f[b - fast + 1] > s[b - slow + 1]

    cost = (fee_bps + slip_bps) / 10_000.0
    in_pos = False
    entry = 0.0
    trades: list[dict] = []
    equity = 1.0
    curve = [1.0]
    for b in range(slow, len(closes)):
        price = closes[b]
        # mark-to-market only for a position held INTO this bar
        if in_pos:
            equity *= price / closes[b - 1]
        # act on the signal of the completed previous bar, executed at this close
        if sig[b - 1] and not in_pos:
            entry = price * (1 + cost)
            in_pos = True
            equity *= 1 - cost
        elif not sig[b - 1] and in_pos:
            exitp = price * (1 - cost)
            trades.append({"entry": round(entry, 8), "exit": round(exitp, 8),
                           "pnl_pct": round((exitp / entry - 1) * 100, 4)})
            in_pos = False
            equity *= 1 - cost
        curve.append(equity)
    if in_pos:
        exitp = closes[-1] * (1 - cost)
        trades.append({"entry": round(entry, 8), "exit": round(exitp, 8),
                       "pnl_pct": round((exitp / entry - 1) * 100, 4)})
        equity *= 1 - cost
    wins = [t for t in trades if t["pnl_pct"] > 0]
    return {
        "source": source,
        "strategy": f"SMA cross {fast}/{slow}",
        "bars": len(closes),
        "fee_bps": fee_bps,
        "slippage_bps": slip_bps,
        "trades": len(trades),
        "win_rate_pct": round(100 * len(wins) / len(trades), 2) if trades else None,
        "total_return_pct": round((equity - 1) * 100, 4),
        "buyhold_return_pct": round((closes[-1] / closes[0] - 1) * 100, 4),
        "max_drawdown_pct": round(max_drawdown(curve) * 100, 4),
        "last_trades": trades[-5:],
        "note": DISCLAIMER,
    }


# ---------------------------------------------------------------------------
# paper trading (simulated orders, persisted locally)
# ---------------------------------------------------------------------------

def _load_paper() -> list:
    try:
        data = json.loads(PAPER_FILE.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except (OSError, ValueError):
        return []


def paper_trade(args: dict) -> dict:
    side = str(args.get("side") or "").lower()
    if side not in ("buy", "sell"):
        raise ValueError("side must be buy or sell")
    qty = float(args.get("qty") or 0)
    price = float(args.get("price") or 0)
    if qty <= 0 or price <= 0:
        raise ValueError("qty and price must be positive")
    book = _load_paper()
    order = {
        "id": len(book) + 1,
        "time": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "symbol": str(args.get("symbol") or "BTCUSDT"),
        "side": side,
        "qty": qty,
        "price": price,
        "value": round(qty * price, 4),
        "note": str(args.get("note") or "")[:200],
        "mode": "paper",
    }
    book.append(order)
    PAPER_FILE.parent.mkdir(parents=True, exist_ok=True)
    PAPER_FILE.write_text(json.dumps(book, ensure_ascii=False, indent=1), encoding="utf-8")
    return {"accepted": order, "total_orders": len(book), "note": PAPER_NOTE}


def paper_trades_list(_args: dict = None) -> dict:
    book = _load_paper()
    buys = sum(o["value"] for o in book if o["side"] == "buy")
    sells = sum(o["value"] for o in book if o["side"] == "sell")
    return {"orders": len(book), "buy_value": round(buys, 2), "sell_value": round(sells, 2),
            "book": book[-20:], "note": PAPER_NOTE}


def get_trading_tools():
    return [
        Tool(
            name="quant_indicators",
            description="Compute return, max drawdown, SMA/EMA/RSI and annualized Sharpe over a numeric price series (values, window)",
            parameters=_schema({"values": {"type": "array", "items": {"type": "number"}}, "window": {"type": "integer"}}, ["values"]),
            safe=True,
            run=indicators,
        ),
        Tool(
            name="csv_ohlcv_import",
            description="Validate and summarize an OHLCV CSV export (MetaTrader 5 / TradingView): needs Close column, rejects malformed rows",
            parameters=_schema({"path": {"type": "string"}}, ["path"]),
            safe=False,
            run=csv_ohlcv_import,
        ),
        Tool(
            name="backtest_sma_cross",
            description="Reproducible SMA-cross backtest with fee_bps and slippage_bps on given values or a coin's daily closes (coin, days, fast, slow)",
            parameters=_schema(
                {"values": {"type": "array", "items": {"type": "number"}},
                 "coin": {"type": "string"}, "days": {"type": "string"},
                 "fast": {"type": "integer"}, "slow": {"type": "integer"},
                 "fee_bps": {"type": "number"}, "slippage_bps": {"type": "number"}},
                [],
            ),
            safe=True,
            run=backtest_sma_cross,
        ),
        Tool(
            name="paper_trade",
            description="Record a simulated (paper) order — symbol, side buy/sell, qty, price. No live orders, no money.",
            parameters=_schema({"symbol": {"type": "string"}, "side": {"type": "string"}, "qty": {"type": "number"}, "price": {"type": "number"}, "note": {"type": "string"}}, ["side", "qty", "price"]),
            safe=False,
            run=paper_trade,
        ),
        Tool(
            name="paper_trades_list",
            description="List the local paper-trading book with buy/sell totals",
            parameters=_schema({}, []),
            safe=True,
            run=paper_trades_list,
        ),
    ]
