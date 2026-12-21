"""TradeLab bridge: turns the local TradeLab risk engine into ARX tools.

This reads the downloaded TradeLab source (risk-engine.js / platform.js) and
exposes a stable, auditable interface. For data we use the same keyless
CoinGecko history that ARX already uses, then apply the TradeLab sizing rules
(ported deterministically) and the upgraded strategy_lab signals.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

try:
    from .registry import Tool
    from .market import market_history
    from .strategy_lab import benchmark as _lab_benchmark
    from .analysis import prediction_benchmark
except ImportError:  # flat import fallback
    from arx.tools.registry import Tool
    from arx.tools.market import market_history
    from arx.tools.strategy_lab import benchmark as _lab_benchmark
    from arx.tools.analysis import prediction_benchmark

TRADELAB_DIR = Path("/tmp/opencode/arx-sources/tradelab")


def _schema(properties: dict, required: list) -> dict:
    return {"type": "object", "properties": properties, "required": required}


# --- Port of TradeLab risk-engine sizing (deterministic, same formula) ---
# JS: budget=e*r/(100*SCALE); raw=budget*SCALE/(l+c); cap=min(raw,mx); lot=floor(cap/st)*st
def tradelab_sizing(equity: float, risk_pct: float, loss_per_lot: float,
                    commission: float = 0.0, min_lot: float = 0.01,
                    step: float = 0.01, max_lot: float = 100.0) -> dict:
    if equity <= 0 or risk_pct <= 0 or risk_pct > 2 or loss_per_lot <= 0:
        raise ValueError("invalid parameters (risk max 2%)")
    budget = equity * risk_pct / 100.0
    raw = budget / (loss_per_lot + commission)
    cap = min(raw, max_lot)
    lot = math.floor(cap / step) * step
    if lot < min_lot:
        lot = 0.0
    return {
        "lot": round(lot, 8),
        "budget": round(budget, 8),
        "estimated_loss": round(lot * (loss_per_lot + commission), 8),
        "skip": lot == 0.0,
        "model": "tradelab-risk-engine (ported)",
    }


def tradelab_plan(args: dict) -> dict:
    equity = float(args.get("equity") or 10000)
    risk = float(args.get("risk_pct") or 1.0)
    entry = float(args.get("entry") or 0)
    stop = float(args.get("stop") or 0)
    target = float(args.get("target") or 0)
    side = str(args.get("side") or "buy").lower()
    value_per_unit = float(args.get("value_per_unit") or 100.0)
    commission = float(args.get("commission") or 0.0)
    if side not in ("buy", "sell"):
        return {"error": "side must be buy or sell"}
    if entry <= 0 or stop <= 0 or target <= 0:
        return {"error": "entry, stop, target must be positive"}
    if side == "buy" and not (stop < entry < target):
        return {"error": "for buy: stop < entry < target"}
    if side == "sell" and not (stop > entry > target):
        return {"error": "for sell: stop > entry > target"}
    loss_per_lot = abs(entry - stop) * value_per_unit + commission
    size = tradelab_sizing(equity, risk, loss_per_lot, commission)
    rr = abs(target - entry) / abs(entry - stop)
    return {
        "side": side,
        "entry": entry, "stop": stop, "target": target,
        "rr": round(rr, 4),
        **size,
        "note": "paper planning only; no live order"
    }


def tradelab_source_status() -> dict:
    files = ["console.html", "platform.js", "assets/risk-engine.js", "terminal.js"]
    present = {f: (TRADELAB_DIR / f).is_file() for f in files}
    return {"dir": str(TRADELAB_DIR), "files": present, "ok": all(present.values())}


def get_tradelab_tools() -> list:
    return [
        Tool(
            name="tradelab_status",
            description="Report which TradeLab source files are present locally (downloaded from trade-lab-terminal).",
            parameters=_schema({}, []),
            safe=True,
            run=lambda _args: tradelab_source_status(),
        ),
        Tool(
            name="tradelab_plan",
            description="Position sizing and R:R plan using the TradeLab risk-engine formula (paper only).",
            parameters=_schema({
                "equity": {"type": "number"},
                "risk_pct": {"type": "number"},
                "entry": {"type": "number"},
                "stop": {"type": "number"},
                "target": {"type": "number"},
                "side": {"type": "string"},
                "value_per_unit": {"type": "number"},
                "commission": {"type": "number"},
            }, ["equity", "risk_pct", "entry", "stop", "target"]),
            safe=True,
            run=tradelab_plan,
        ),
        Tool(
            name="tradelab_strategy",
            description="Run the 13-strategy daily benchmark on a coin (bitcoin/ethereum) using real Gate candles.",
            parameters=_schema({"coin": {"type": "string"}}, ["coin"]),
            safe=True,
            run=lambda args: _lab_benchmark(str(args.get("coin") or "bitcoin")),
        ),
    ]
