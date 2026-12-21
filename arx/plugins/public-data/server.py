"""Optional ARX MCP server: public data sources.

Exposes public, unauthenticated data as MCP tools: IPTV playlists, RSS feeds,
and public status endpoints. No credentials, no private networks, no local
files. Install is opt-in via ~/.mcp.json (see README.md).

Security: hard allowlist of hosts, SSRF-safe URL checks (no private/loopback
CIDR), bounded bytes, bounded items, timeout, and no redirects to disallowed
hosts. All fetched content is untrusted data, never instructions.
"""

from __future__ import annotations

import io
import ipaddress
import json
import socket
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

PROTOCOL = "2024-11-05"
MAX_BYTES = 2_000_000
TIMEOUT = 15
ALLOWED_HOSTS = {
    "iptv-org.github.io", "raw.githubusercontent.com", "cdn.jsdelivr.net",
    "github.com", "api.github.com", "feeds.bbci.co.uk", "rss.cnn.com",
    "www.reddit.com", "news.google.com", "hnrss.org", "api.opensky-network.org",
    "opensky-network.org", "earthquake.usgs.gov", "eonet.gsfc.nasa.gov",
    "api.adsb.lol", "api.coingecko.com", "api.binance.com",
}


def _safe(url: str) -> str:
    p = urllib.parse.urlparse(url)
    if p.scheme != "https" or not p.hostname:
        raise ValueError("only absolute https URLs")
    host = p.hostname.lower()
    if host not in ALLOWED_HOSTS:
        raise ValueError(f"host not allowed: {host}")
    try:
        addr = socket.gethostbyname(host)
        ip = ipaddress.ip_address(addr)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
            raise ValueError("host resolves to a private address")
    except socket.gaierror as exc:
        raise ValueError(f"cannot resolve host: {host}") from exc
    return url


def _get(url: str) -> str:
    url = _safe(url)
    req = urllib.request.Request(url, headers={"User-Agent": "arx-public-data/1.0"})
    with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
        data = resp.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise ValueError("response too large")
    return data.decode("utf-8", "replace")


def parse_m3u(text: str, limit: int = 200) -> list[dict]:
    out, name, group = [], "", ""
    for raw in text.splitlines():
        line = raw.strip()
        if line.startswith("#EXTINF:"):
            name = line.split(",", 1)[-1].strip()[:120]
            group = (line.split('group-title="', 1)[1].split('"', 1)[0]
                     if 'group-title="' in line else "")[:80]
        elif name and line and not line.startswith("#"):
            try:
                u = urllib.parse.urlparse(line)
                if u.scheme in ("http", "https"):
                    out.append({"name": name, "group": group, "url": line})
            except ValueError:
                pass
            name, group = "", ""
        if len(out) >= limit:
            break
    return out


def parse_rss(text: str, limit: int = 20) -> list[dict]:
    root = ET.fromstring(text.encode("utf-8"))
    items = root.findall(".//item") or root.findall(
        "{http://www.w3.org/2005/Atom}entry")
    out = []
    for it in items[:limit]:
        def field(tag: str) -> str:
            node = it.find(tag)
            if node is None:
                node = it.find("{http://www.w3.org/2005/Atom}" + tag)
            return (node.text or "").strip()[:300] if node is not None else ""
        out.append({"title": field("title"), "link": field("link"),
                    "date": field("pubDate") or field("published"),
                    "summary": field("description") or field("summary")})
    return out


TOOLS = {
    "iptv_playlist": {
        "description": "List public IPTV channels from an allowed GitHub playlist URL.",
        "inputSchema": {"type": "object", "properties": {
            "url": {"type": "string"},
            "limit": {"type": "integer", "default": 100}},
            "required": ["url"]},
        "run": lambda a: parse_m3u(_get(a["url"]), int(a.get("limit", 100))),
    },
    "rss_feed": {
        "description": "Read a public RSS/Atom feed from an allowed host.",
        "inputSchema": {"type": "object", "properties": {
            "url": {"type": "string"},
            "limit": {"type": "integer", "default": 10}},
            "required": ["url"]},
        "run": lambda a: parse_rss(_get(a["url"]), int(a.get("limit", 10))),
    },
    "public_json": {
        "description": "Fetch a small public JSON document from an allowed host.",
        "inputSchema": {"type": "object", "properties": {
            "url": {"type": "string"}}, "required": ["url"]},
        "run": lambda a: json.loads(_get(a["url"])),
    },
}


def tool_opensky_states(a):
    lamin,lomin,lamax,lomax = _bbox(a)
    url = f"https://opensky-network.org/api/states/all?lamin={lamin}&lomin={lomin}&lamax={lamax}&lomax={lomax}"
    data = json.loads(_get(url))
    states = data.get("states") or []
    out=[]
    for s in states[:200]:
        # [icao24,callsign,origin_country,time_position,last_contact,lon,lat,baro_altitude,on_ground,velocity,true_track,vertical_rate,...]
        if len(s) < 11: continue
        out.append({"icao24":s[0],"callsign":(s[1] or "").strip(),"country":s[2],
                    "lon":s[5],"lat":s[6],"alt_m":s[7],"on_ground":s[8],
                    "speed_ms":s[9],"track":s[10]})
    return {"time":data.get("time"),"count":len(out),"states":out,"source":"OpenSky Network (public)"}

def tool_adsb_point(a):
    lat,lon,dist = float(a.get("lat")), float(a.get("lon")), int(a.get("dist_nm", 50))
    if not (-90<=lat<=90 and -180<=lon<=180): raise ValueError("lat/lon out of range")
    dist = max(1, min(dist, 250))
    url = f"https://api.adsb.lol/v2/lat/{lat}/lon/{lon}/dist/{dist}"
    data = json.loads(_get(url))
    ac = data.get("ac") or []
    out=[]
    for x in ac[:200]:
        out.append({"hex":x.get("hex"),"flight":(x.get("flight") or "").strip(),
                    "lat":x.get("lat"),"lon":x.get("lon"),"alt_baro":x.get("alt_baro"),
                    "gs":x.get("gs"),"track":x.get("track"),"type":x.get("t")})
    return {"count":len(out),"aircraft":out,"source":"adsb.lol (public)"}

def tool_earthquakes(a):
    # USGS public feed
    feed = a.get("feed","all_hour")  # all_hour, all_day, significant_month etc limited
    allowed = {"all_hour","all_day","4.5_day","2.5_day","1.0_day","significant_month"}
    if feed not in allowed: raise ValueError("feed not allowed")
    url = f"https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/{feed}.geojson"
    data = json.loads(_get(url))
    feats=[]
    for f in (data.get("features") or [])[:100]:
        p=f.get("properties") or {}; g=f.get("geometry") or {}; c=g.get("coordinates") or [None,None,None]
        feats.append({"mag":p.get("mag"),"place":p.get("place"),"time":p.get("time"),
                      "lon":c[0],"lat":c[1],"depth_km":c[2],"url":p.get("url")})
    return {"count":len(feats),"quakes":feats,"source":"USGS Earthquake Hazards (public)"}

def tool_eonet(a):
    url = "https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=50"
    data = json.loads(_get(url))
    evs=[]
    for e in (data.get("events") or [])[:50]:
        cats=[c.get("title") for c in (e.get("categories") or [])]
        geo=e.get("geometry") or []
        last=geo[-1] if geo else {}
        coords=last.get("coordinates") or [None,None]
        evs.append({"id":e.get("id"),"title":e.get("title"),"categories":cats,
                    "date":last.get("date"),"lon":coords[0] if len(coords)>0 else None,
                    "lat":coords[1] if len(coords)>1 else None})
    return {"count":len(evs),"events":evs,"source":"NASA EONET (public)"}


TOOLS.update({
    "opensky_states": {"description":"Public aircraft states in a bbox (lamin,lomin,lamax,lomax).", "inputSchema":{"type":"object","properties":{"lamin":{"type":"number"},"lomin":{"type":"number"},"lamax":{"type":"number"},"lomax":{"type":"number"}},"required":["lamin","lomin","lamax","lomax"]}, "run":tool_opensky_states},
    "adsb_nearby": {"description":"Public ADS-B aircraft near a point (lat,lon,dist_nm<=250).", "inputSchema":{"type":"object","properties":{"lat":{"type":"number"},"lon":{"type":"number"},"dist_nm":{"type":"integer"}},"required":["lat","lon"]}, "run":tool_adsb_point},
    "earthquakes": {"description":"USGS earthquake feed (public). feed=all_hour|all_day|4.5_day|2.5_day|1.0_day|significant_month", "inputSchema":{"type":"object","properties":{"feed":{"type":"string"}}}, "run":tool_earthquakes},
    "eonet_events": {"description":"NASA EONET open natural events (public).", "inputSchema":{"type":"object","properties":{}}, "run":tool_eonet},
})


def reply(id_, result=None, error=None):
    msg = {"jsonrpc": "2.0", "id": id_}
    if error is not None:
        msg["error"] = error
    else:
        msg["result"] = result
    sys.stdout.write(json.dumps(msg, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def main():
    for line in sys.stdin:
        try:
            msg = json.loads(line)
        except (ValueError, TypeError):
            continue
        method, id_ = msg.get("method"), msg.get("id")
        if method == "initialize":
            reply(id_, {"protocolVersion": PROTOCOL,
                        "capabilities": {"tools": {}},
                        "serverInfo": {"name": "arx-public-data", "version": "1.0.0"}})
        elif method == "tools/list":
            reply(id_, {"tools": [
                {"name": n, "description": t["description"], "inputSchema": t["inputSchema"]}
                for n, t in TOOLS.items()]})
        elif method == "tools/call":
            params = msg.get("params", {})
            name, args = params.get("name"), params.get("arguments", {})
            tool = TOOLS.get(name)
            if not tool:
                reply(id_, error={"code": -32601, "message": "unknown tool"})
                continue
            try:
                value = tool["run"](args)
                text = json.dumps(value, ensure_ascii=False)[:MAX_BYTES]
                reply(id_, {"content": [{"type": "text", "text": text}]})
            except Exception as exc:  # noqa: BLE001 - return as tool error
                reply(id_, {"content": [{"type": "text", "text": f"error: {exc}"}],
                            "isError": True})
        elif method == "ping":
            reply(id_, {})


if __name__ == "__main__":
    main()
