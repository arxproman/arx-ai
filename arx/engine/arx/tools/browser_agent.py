"""Browser-agent tools for ARX AI via the local Obscura headless browser.

Obscura is installed at /usr/local/bin/obscura and supports rendered
fetch (html/text/markdown/links) and JS-eval scraping. The engine agent can
therefore visit real sites, read rendered content and drive simple page
interactions — with robots respected and private-network access disabled
(no --allow-private-network, so the local control plane is not exposed).
"""

import shutil
import subprocess
from urllib.parse import urlsplit

try:
    from .registry import Tool
except ImportError:  # flat import fallback
    from arx.tools.registry import Tool

MAX_CHARS = 12_000
DUMPS = ("markdown", "text", "html", "links")


def _schema(properties: dict, required: list) -> dict:
    return {"type": "object", "properties": properties, "required": required}


def _safe_url(url: str) -> str:
    if not isinstance(url, str) or not url.strip():
        raise ValueError("url required")
    url = url.strip()
    p = urlsplit(url)
    if p.scheme not in ("http", "https") or not p.netloc:
        raise ValueError("only http(s) URLs are allowed")
    host = (p.hostname or "").lower()
    if host in ("localhost", "127.0.0.1", "::1") or host.startswith("192.168.") or host.startswith("10."):
        raise ValueError("private-network URLs are blocked (no --allow-private-network)")
    return url


def browser_status(_args: dict = None) -> dict:
    binary = shutil.which("obscura")
    if not binary:
        return {"available": False, "note": "obscura not on PATH"}
    try:
        proc = subprocess.run([binary, "help"], capture_output=True, text=True, timeout=10)
        text = (proc.stdout or "") + (proc.stderr or "")
        cmds = [c for c in ("fetch", "scrape", "serve", "mcp") if c in text]
    except Exception:
        cmds = []
    return {
        "available": True,
        "binary": binary,
        "commands": cmds,
        "dumps": list(DUMPS),
        "policy": "robots respected; private networks blocked; no cookie dumps",
    }


def browser_fetch(args: dict) -> dict:
    url = _safe_url(args.get("url"))
    dump = str(args.get("dump") or "markdown").lower()
    if dump not in DUMPS:
        raise ValueError(f"dump must be one of {DUMPS}")
    binary = shutil.which("obscura")
    if not binary:
        return {"error": "obscura not installed"}
    try:
        proc = subprocess.run(
            [binary, "--obey-robots", "fetch", "--dump", dump, url],
            capture_output=True, text=True, timeout=int(args.get("timeout") or 90),
        )
    except subprocess.TimeoutExpired:
        return {"error": "browser fetch timed out", "url": url}
    status = (proc.stderr or "").strip().splitlines()
    content = (proc.stdout or "").strip()
    truncated = len(content) > MAX_CHARS
    return {
        "url": url,
        "dump": dump,
        "rc": proc.returncode,
        "page_status": next((s for s in status if "Page loaded" in s or "Error" in s), status[-1] if status else ""),
        "content": content[:MAX_CHARS],
        "truncated": truncated,
        "note": "rendered by local obscura; site content may require JS interaction (use browser_scrape eval)",
    }


def browser_scrape(args: dict) -> dict:
    """Run a small JS expression on a real rendered page (DOM read / click)."""
    url = _safe_url(args.get("url"))
    expression = str(args.get("eval") or "document.title")
    binary = shutil.which("obscura")
    if not binary:
        return {"error": "obscura not installed"}
    try:
        proc = subprocess.run(
            [binary, "--obey-robots", "scrape", "--format", "json", "--timeout", "60",
             "-e", expression, url],
            capture_output=True, text=True, timeout=100,
        )
    except subprocess.TimeoutExpired:
        return {"error": "browser scrape timed out", "url": url}
    out = (proc.stdout or "").strip()
    return {
        "url": url,
        "eval": expression,
        "rc": proc.returncode,
        "result": out[:MAX_CHARS],
        "stderr": (proc.stderr or "").strip()[-400:],
        "note": "read-only page automation by default; never supply credentials in eval text",
    }


def get_browser_tools():
    return [
        Tool(
            name="browser_status",
            description="Report local browser-agent (Obscura) availability, commands and safety policy",
            parameters=_schema({}, []),
            safe=True,
            run=browser_status,
        ),
        Tool(
            name="browser_fetch",
            description="Visit an http(s) URL in a real headless browser and return rendered markdown/text/html/links (robots respected, private network blocked)",
            parameters=_schema({"url": {"type": "string"}, "dump": {"type": "string"},
                                "timeout": {"type": "integer"}}, ["url"]),
            safe=True,
            run=browser_fetch,
        ),
        Tool(
            name="browser_scrape",
            description="Run a small JS expression on a rendered page via Obscura (read DOM, click simple controls); no credentials in eval text",
            parameters=_schema({"url": {"type": "string"}, "eval": {"type": "string"}}, ["url"]),
            safe=False,
            run=browser_scrape,
        ),
    ]
