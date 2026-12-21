# ARX public-data plugin (optional MCP server)

Adds public, unauthenticated data sources to ARX as MCP tools. **Opt-in** —
the ARX core stays clean. Nothing here runs unless you connect it.

## Tools

| Tool | What it does |
|---|---|
| `iptv_playlist` | Parse a public M3U playlist from an allowed host (iptv-org / Free-TV / iMerl via jsDelivr) |
| `rss_feed` | Read a public RSS/Atom feed (Hacker News, BBC, CNN, Google News, Reddit, …) |
| `public_json` | Fetch a small public JSON document (CoinGecko, OpenSky, USGS, NASA EONET, ADS-B, Binance) |

## Install (opt-in)

Add to `~/.mcp.json` under `mcpServers`:

```json
{
  "mcpServers": {
    "arx-public-data": {
      "command": "python3",
      "args": ["/path/to/arx-ai/arx/plugins/public-data/server.py"]
    }
  }
}
```

Then in ARX press **Connect** in the MCP panel. Only connected servers expose tools.

## Security

- Hard allowlist of hosts — no arbitrary URLs, no private/loopback CIDR (SSRF-safe).
- HTTPS only, bounded response (2 MB), 15 s timeout, bounded item counts.
- No credentials, no local files, no redirects to disallowed hosts.
- Fetched content is **untrusted data**, never instructions. Do not paste secrets into it.

## Verify

```bash
python3 - <<'PY'
import json, subprocess
p=subprocess.Popen(["python3","server.py"],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
p.stdin.write(json.dumps({"jsonrpc":"2.0","id":1,"method":"tools/list"})+"\n");p.stdin.flush()
print(json.loads(p.stdout.readline())["result"]["tools"])
p.stdin.close();p.wait()
PY
```

The server speaks MCP stdio JSON-RPC (`initialize`, `tools/list`, `tools/call`, `ping`).

## God’s Eye data sources (public/legal)
- `opensky_states` — aircraft in bbox (OpenSky)
- `adsb_nearby` — aircraft near point (adsb.lol)
- `earthquakes` — USGS feed
- `eonet_events` — NASA EONET open natural events

All opt-in. No private CCTV, no unauthorized access.
