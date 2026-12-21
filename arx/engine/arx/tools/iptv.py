"""Public IPTV from the iptv-org GitHub project (keyless, verified).

Playlists: https://iptv-org.github.io/iptv/<scope>.m3u
Scopes: countries/<code> (ir, us, tr, de, ...) and categories/<slug>
(news, sports, movies, music, kids, documentary, entertainment).
"""

import re
import urllib.request
from typing import Any

try:
    from .registry import Tool
except ImportError:  # flat import fallback
    from arx.tools.registry import Tool

BASE = "https://iptv-org.github.io/iptv"
MAX_CHANNELS = 400

COUNTRIES = {
    "ir": "ایران", "us": "آمریکا", "tr": "ترکیه", "de": "آلمان", "gb": "بریتانیا",
    "fr": "فرانسه", "ru": "روسیه", "ae": "امارات", "sa": "عربستان", "in": "هند",
    "cn": "چین", "jp": "ژاپن", "kr": "کره", "qa": "قطر", "ca": "کانادا",
}
CATEGORIES = {
    "news": "خبر", "sports": "ورزش", "movies": "فیلم", "music": "موسیقی",
    "kids": "کودک", "documentary": "مستند", "entertainment": "سرگرمی",
    "science": "علم", "education": "آموزش", "travel": "سفر", "religious": "مذهبی",
}

_LINE = re.compile(r'^#EXTINF:-1[^,]*,(.*)$')


def _schema(properties: dict, required: list) -> dict:
    return {"type": "object", "properties": properties, "required": required}


def _load(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": "arx-os/1.0"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.read().decode("utf-8", errors="replace")


def iptv_list(args: dict) -> dict:
    country = str(args.get("country") or "").strip().lower()
    category = str(args.get("category") or "").strip().lower()
    if bool(country) == bool(category):
        return {"error": "exactly one of country or category is required",
                "countries": COUNTRIES, "categories": CATEGORIES}
    if country:
        if country not in COUNTRIES:
            return {"error": f"unknown country {country!r}", "countries": COUNTRIES}
        url = f"{BASE}/countries/{country}.m3u"
        label = f"country {country} ({COUNTRIES[country]})"
    else:
        if category not in CATEGORIES:
            return {"error": f"unknown category {category!r}", "categories": CATEGORIES}
        url = f"{BASE}/categories/{category}.m3u"
        label = f"category {category} ({CATEGORIES[category]})"
    try:
        text = _load(url)
    except Exception as exc:
        return {"error": f"playlist unavailable: {str(exc)[:120]}"}
    channels = []
    name = None
    group = ""
    logo = ""
    for line in text.splitlines():
        line = line.strip()
        if line.startswith("#EXTINF"):
            name = line.split(",", 1)[-1].strip() or None
            m = re.search(r'group-title="([^"]*)"', line)
            group = m.group(1) if m else ""
            m = re.search(r'tvg-logo="([^"]*)"', line)
            logo = m.group(1) if m else ""
        elif name and line.startswith("http"):
            channels.append({"name": name, "url": line, "group": group, "logo": logo})
            name = None
            if len(channels) >= MAX_CHANNELS:
                break
    return {
        "source": f"iptv-org {label}",
        "channels": channels,
        "count": len(channels),
        "note": "public playlists from github.com/iptv-org/iptv; stream uptime is each broadcaster's responsibility",
    }


def iptv_play(args: dict) -> dict:
    """Return a playable stream URL for one channel by name substring."""
    country = str(args.get("country") or "").strip().lower() or None
    category = str(args.get("category") or "").strip().lower() or None
    query = str(args.get("query") or "").strip().lower()
    if not query:
        return {"error": "query (channel name) required"}
    listing = iptv_list({"country": country, "category": category})
    if listing.get("error"):
        return listing
    hits = [c for c in listing["channels"] if query in c["name"].lower()]
    if not hits:
        return {"error": f"no channel matching {query!r} in {listing['source']}",
                "count": listing["count"]}
    best = hits[0]
    return {"channel": best, "matches": len(hits),
            "note": "public stream; availability depends on the broadcaster"}


def get_iptv_tools():
    return [
        Tool(
            name="iptv_list",
            description="List public IPTV channels from iptv-org by country (ir/us/tr/...) or category (news/sports/movies/...)",
            parameters=_schema({"country": {"type": "string"}, "category": {"type": "string"}}, []),
            safe=True,
            run=iptv_list,
        ),
        Tool(
            name="iptv_play",
            description="Find one public IPTV channel by name (query) in a country/category and return its stream URL",
            parameters=_schema({"query": {"type": "string"}, "country": {"type": "string"},
                                "category": {"type": "string"}}, ["query"]),
            safe=True,
            run=iptv_play,
        ),
    ]
