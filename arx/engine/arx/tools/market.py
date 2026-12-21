"""Real-time market knowledge tools (keyless, geo-safe public APIs).

Sources (all keyless, verified reachable from this network):
  - CoinGecko simple/price + market_chart + search/trending (crypto majors)
  - alternative.me Fear & Greed index (crypto sentiment)
  - open.er-api.com USD rates (fiat incl. IRR)

Every result carries source attribution, observation time and per-source
failure isolation: one dead endpoint never blanks the whole overview.
"""

import json
import time
import urllib.request
from typing import Any

try:
    from .registry import Tool
except ImportError:  # flat import fallback
    from arx.tools.registry import Tool


def _schema(properties: dict, required: list) -> dict:
    return {"type": "object", "properties": properties, "required": required}


def _get_json(url: str, timeout: float = 10.0):
    req = urllib.request.Request(url, headers={"User-Agent": "arx-os/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))


MAJORS = [
    ("bitcoin", "BTC"),
    ("ethereum", "ETH"),
    ("solana", "SOL"),
    ("binancecoin", "BNB"),
    ("ripple", "XRP"),
    ("tether", "USDT"),
]

FIAT = ["EUR", "GBP", "TRY", "AED", "IRR", "RUB", "CNY"]


def market_overview() -> dict:
    """Crypto majors + 24h change, Fear & Greed and USD fiat rates."""
    out: dict[str, Any] = {"observed_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "sources": {}}

    ids = ",".join(cid for cid, _ in MAJORS)
    try:
        data = _get_json(
            "https://api.coingecko.com/api/v3/simple/price"
            f"?ids={ids}&vs_currencies=usd&include_24hr_change=true&include_market_cap=true"
        )
        coins = {}
        for cid, symbol in MAJORS:
            row = data.get(cid) or {}
            coins[symbol] = {
                "usd": row.get("usd"),
                "change_24h_pct": round(row["usd_24h_change"], 2) if row.get("usd_24h_change") is not None else None,
                "market_cap_usd": row.get("usd_market_cap"),
            }
        out["coins"] = coins
        out["sources"]["coingecko"] = "https://api.coingecko.com (keyless, ~1-2 min delay)"
    except Exception as exc:
        out["coins"] = {}
        out["sources"]["coingecko"] = f"unavailable: {str(exc)[:120]}"

    try:
        fng = _get_json("https://api.alternative.me/fng/?limit=1")
        entry = (fng.get("data") or [{}])[0]
        out["fear_greed"] = {
            "value": int(entry.get("value", 0)),
            "label": entry.get("value_classification"),
        }
        out["sources"]["alternative.me"] = "https://alternative.me/fng/ (daily index)"
    except Exception as exc:
        out["fear_greed"] = None
        out["sources"]["alternative.me"] = f"unavailable: {str(exc)[:120]}"

    try:
        rates = _get_json("https://open.er-api.com/v6/latest/USD")
        r = rates.get("rates") or {}
        out["usd_rates"] = {k: r.get(k) for k in FIAT if r.get(k) is not None}
        out["sources"]["er-api"] = "https://open.er-api.com (daily fiat close)"
    except Exception as exc:
        out["usd_rates"] = {}
        out["sources"]["er-api"] = f"unavailable: {str(exc)[:120]}"

    return out


def market_trending() -> dict:
    """Trending searches on CoinGecko right now."""
    out = {"observed_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "coins": []}
    try:
        data = _get_json("https://api.coingecko.com/api/v3/search/trending")
        for item in (data.get("coins") or [])[:10]:
            coin = item.get("item") or {}
            out["coins"].append({
                "name": coin.get("name"),
                "symbol": coin.get("symbol"),
                "rank": coin.get("market_cap_rank"),
                "score": coin.get("score"),
            })
        out["source"] = "https://api.coingecko.com/api/v3/search/trending"
    except Exception as exc:
        out["error"] = str(exc)[:160]
    return out


def market_history(args: dict) -> dict:
    """Price history for one coin. Args: coin (coingecko id), days."""
    coin = str(args.get("coin") or "bitcoin").strip().lower()
    days = str(args.get("days") or "7").strip()
    if days not in ("1", "7", "14", "30", "90", "365"):
        days = "7"
    url = (
        "https://api.coingecko.com/api/v3/coins/"
        f"{coin}/market_chart?vs_currency=usd&days={days}&interval=daily"
    )
    try:
        data = _get_json(url, timeout=15)
        prices = data.get("prices") or []
        series = [
            {"date": time.strftime("%Y-%m-%d", time.gmtime(p[0] / 1000)), "usd": p[1]}
            for p in prices
        ]
        # keep tool payloads small by default; the backtest needs the full path
        shown = series if args.get("full") else series[-32:]
        return {
            "coin": coin,
            "days": days,
            "points": len(series),
            "first_usd": series[0]["usd"] if series else None,
            "last_usd": series[-1]["usd"] if series else None,
            "series": shown,
            "source": "https://api.coingecko.com (daily close)",
        }
    except Exception as exc:
        return {"coin": coin, "error": str(exc)[:160]}


def get_market_tools():
    return [
        Tool(
            name="market_overview",
            description="Live crypto majors (BTC/ETH/SOL/BNB/XRP/USDT) with 24h change, Fear&Greed index and USD fiat rates incl. IRR",
            parameters=_schema({}, []),
            safe=True,
            run=lambda _args: market_overview(),
        ),
        Tool(
            name="market_trending",
            description="Currently trending crypto coins (CoinGecko trending)",
            parameters=_schema({}, []),
            safe=True,
            run=lambda _args: market_trending(),
        ),
        Tool(
            name="market_history",
            description="USD price history for one coin (coin, days: 1/7/14/30/90/365)",
            parameters=_schema(
                {"coin": {"type": "string"}, "days": {"type": "string"}},
                ["coin"],
            ),
            safe=True,
            run=market_history,
        ),
    ]
