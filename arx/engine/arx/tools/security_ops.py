"""Defensive security / forensics tools (blue-team, local, read-only).

All tools are safe/read-only and operate on the local machine only.
No exploitation, no credential attacks, no unauthorized scanning.
"""

from __future__ import annotations

import json
import os
import platform
import re
import shutil
import socket
import subprocess
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

try:
    from .registry import Tool
except ImportError:  # flat import fallback
    from arx.tools.registry import Tool


def _schema(properties: dict, required: list) -> dict:
    return {"type": "object", "properties": properties, "required": required}


def _run(cmd: list[str], timeout: int = 10) -> dict:
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return {"ok": r.returncode == 0, "out": (r.stdout or "")[:8000], "err": (r.stderr or "")[:2000], "rc": r.returncode}
    except FileNotFoundError:
        return {"ok": False, "out": "", "err": f"not found: {cmd[0]}", "rc": 127}
    except Exception as e:
        return {"ok": False, "out": "", "err": str(e), "rc": 1}


def security_posture(_args: dict) -> dict:
    """Quick local security posture snapshot (read-only)."""
    checks = {}
    # firewall
    ufw = _run(["ufw", "status"])
    checks["ufw"] = ufw["out"].splitlines()[:3] if ufw["ok"] else "unavailable"
    # listening ports
    ss = _run(["ss", "-tuln"])
    lines = [l for l in ss["out"].splitlines() if "LISTEN" in l]
    checks["listening_count"] = len(lines)
    checks["listening_sample"] = lines[:10]
    # failed logins
    journal = _run(["journalctl", "-p", "3", "-n", "20", "--no-pager"])
    checks["recent_errors"] = journal["out"].splitlines()[-10:] if journal["ok"] else "unavailable"
    # pending updates (best-effort)
    apt = _run(["apt", "list", "--upgradable"])
    if apt["ok"]:
        up = [l for l in apt["out"].splitlines() if "/" in l]
        checks["upgradable_packages"] = len(up)
    checks["kernel"] = platform.release()
    checks["hostname"] = socket.gethostname()
    checks["ts"] = datetime.now(timezone.utc).isoformat()
    checks["note"] = "defensive snapshot only; no changes made"
    return checks


def listening_ports(_args: dict) -> dict:
    r = _run(["ss", "-tulpen"])
    rows = []
    for line in r["out"].splitlines()[1:40]:
        rows.append(line[:200])
    return {"count": len(rows), "ports": rows, "source": "ss -tulpen"}


def process_list(args: dict) -> dict:
    limit = int(args.get("limit") or 30)
    limit = max(5, min(limit, 100))
    r = _run(["ps", "aux", "--sort=-%cpu"])
    lines = r["out"].splitlines()
    return {"processes": lines[: limit + 1], "total_lines": len(lines) - 1}


def auth_log_tail(args: dict) -> dict:
    n = int(args.get("lines") or 30)
    n = max(5, min(n, 200))
    # prefer journalctl; fall back to auth.log
    r = _run(["journalctl", "-u", "ssh", "-n", str(n), "--no-pager"])
    if r["ok"] and r["out"].strip():
        return {"source": "journalctl ssh", "lines": r["out"].splitlines()[-n:]}
    for path in ("/var/log/auth.log", "/var/log/secure"):
        p = Path(path)
        if p.exists():
            try:
                lines = p.read_text(errors="replace").splitlines()[-n:]
                return {"source": path, "lines": lines}
            except Exception:
                pass
    return {"error": "no auth log source available (need journalctl or /var/log/auth.log)"}


def file_integrity(args: dict) -> dict:
    """SHA-256 of a file (for integrity baseline)."""
    path = str(args.get("path") or "").strip()
    if not path:
        return {"error": "path required"}
    p = Path(path).expanduser()
    if not p.is_file():
        return {"error": "file not found"}
    if p.stat().st_size > 50_000_000:
        return {"error": "file too large (>50MB)"}
    import hashlib
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return {"path": str(p), "sha256": h.hexdigest(), "bytes": p.stat().st_size}


def dns_lookup(args: dict) -> dict:
    host = str(args.get("host") or "").strip()
    if not host or not re.match(r"^[A-Za-z0-9._-]+$", host):
        return {"error": "valid host required"}
    try:
        infos = socket.getaddrinfo(host, None)
        addrs = sorted({i[4][0] for i in infos})
        return {"host": host, "addresses": addrs[:20]}
    except Exception as e:
        return {"host": host, "error": str(e)}


def http_headers(args: dict) -> dict:
    """Fetch response headers only (no body) for a public https URL."""
    url = str(args.get("url") or "").strip()
    if not url.startswith("https://"):
        return {"error": "https URL required"}
    import urllib.request
    req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "arx-security/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            hdrs = {k: v for k, v in r.headers.items()}
            sec = {k: hdrs[k] for k in ("Strict-Transport-Security", "Content-Security-Policy",
                   "X-Content-Type-Options", "X-Frame-Options", "Referrer-Policy",
                   "Permissions-Policy") if k in hdrs}
            return {"url": url, "status": r.status, "security_headers": sec, "server": hdrs.get("Server")}
    except Exception as e:
        return {"url": url, "error": str(e)[:200]}


def get_security_tools():
    return [
        Tool(name="security_posture", description="Read-only local security posture snapshot (firewall, ports, errors, updates)",
             parameters=_schema({}, []), safe=True, run=security_posture),
        Tool(name="listening_ports", description="List listening TCP/UDP ports (ss)",
             parameters=_schema({}, []), safe=True, run=listening_ports),
        Tool(name="process_list", description="List top processes by CPU",
             parameters=_schema({"limit": {"type": "integer"}}, []), safe=True, run=process_list),
        Tool(name="auth_log_tail", description="Tail recent SSH/auth log lines (local)",
             parameters=_schema({"lines": {"type": "integer"}}, []), safe=True, run=auth_log_tail),
        Tool(name="file_integrity_sha256", description="SHA-256 hash of a local file for integrity baseline",
             parameters=_schema({"path": {"type": "string"}}, ["path"]), safe=True, run=file_integrity),
        Tool(name="dns_lookup", description="Resolve a hostname to addresses (local resolver)",
             parameters=_schema({"host": {"type": "string"}}, ["host"]), safe=True, run=dns_lookup),
        Tool(name="http_security_headers", description="Fetch security headers of a public HTTPS URL (HEAD only)",
             parameters=_schema({"url": {"type": "string"}}, ["url"]), safe=True, run=http_headers),
    ]
