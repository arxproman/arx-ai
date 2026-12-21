#!/usr/bin/env python3
"""Refresh curated GitHub repository metadata; never downloads or executes upstream code."""
import json
import os
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CATALOG = ROOT / "resources" / "catalog.json"
TOKEN = os.getenv("GITHUB_TOKEN", "")

data = json.loads(CATALOG.read_text())
headers = {"Accept": "application/vnd.github+json", "User-Agent": "arx-os-resource-index"}
if TOKEN:
    headers["Authorization"] = f"Bearer {TOKEN}"
for item in data["githubProjects"]:
    url = "https://api.github.com/repos/" + item["id"]
    request = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            repo = json.load(response)
        item.update({
            "description": repo.get("description"),
            "stars": repo.get("stargazers_count"),
            "license": (repo.get("license") or {}).get("spdx_id"),
            "archived": repo.get("archived", False),
            "updatedAt": repo.get("pushed_at"),
            "defaultBranch": repo.get("default_branch"),
            "htmlUrl": repo.get("html_url"),
            "checkedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        })
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
        item["metadataError"] = str(exc)[:180]
    time.sleep(0.15)
data["lastRefreshed"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
CATALOG.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
