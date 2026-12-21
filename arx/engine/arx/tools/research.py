"""ARX Omega R&D tools: continuous discovery, vetting and draft-skill staging.

Mirrors the arx-omega-rd skill in executable form. Drafts are staged under
engine/data/rd-drafts (gitignored) — never auto-activated.
"""

import json
import re
import time
import urllib.request
from pathlib import Path

try:
    from .registry import Tool
except ImportError:  # flat import fallback
    from arx.tools.registry import Tool

DRAFTS = Path(__file__).resolve().parent.parent.parent / "data" / "rd-drafts"
LEDGER = DRAFTS / "ledger.json"
SKIP = {"topics", "login", "signup", "features", "sponsors", "readme", "security",
        "pricing", "site", "enterprise", "orgs", "users", "settings", "explore",
        "collections", "trending", "marketplace", "about", "resources", "docs", "blog"}
CATEGORIES = {
    "api": "عمومی و APIها", "public": "API و دادهٔ عمومی", "iran-api": "API ایرانی",
    "iran": "منابع ایران", "trade": "ترید و کوانت", "awesome": "لیستهای awesome",
    "osint": "OSINT", "mcp": "MCP و serverها", "ai": "ایجنتهای AI",
    "skill": "اسکیلها", "llm": "LLM و مدلها", "local-ai": "AI محلی", "iptv": "IPTV",
}


def _schema(properties: dict, required: list) -> dict:
    return {"type": "object", "properties": properties, "required": required}


def _load_ledger() -> dict:
    try:
        d = json.loads(LEDGER.read_text(encoding="utf-8"))
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def _save_ledger(data: dict) -> None:
    DRAFTS.mkdir(parents=True, exist_ok=True)
    tmp = LEDGER.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(LEDGER)


def topic_scan(args: dict) -> dict:
    topic = str(args.get("topic") or "").strip().lower()
    if topic not in CATEGORIES:
        return {"error": f"unknown topic {topic!r}", "categories": CATEGORIES}
    url = f"https://github.com/topics/{topic}"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "arx-os/rd"})
        with urllib.request.urlopen(req, timeout=25) as r:
            html = r.read().decode("utf-8", errors="replace")
    except Exception as exc:
        return {"error": f"topic page unavailable: {str(exc)[:120]}", "url": url}
    names = set()
    for m in re.finditer(r'href="/([\w.-]+/[\w.-]+)"', html):
        owner, name = m.group(1).split("/", 1)
        if owner.lower() in SKIP or name.lower() in SKIP:
            continue
        names.add(f"{owner}/{name}")
    repos = sorted(names)
    ledger = _load_ledger()
    seen = sum(1 for r in repos if r in ledger)
    return {
        "topic": topic,
        "category": CATEGORIES[topic],
        "source": url,
        "repos": repos,
        "count": len(repos),
        "already_vetted": seen,
        "note": "catalog discovery only — license, activity and usability still need vetting",
    }


def vet_candidates(args: dict) -> dict:
    """Record vetting decisions in the ledger (no code is installed)."""
    repos = args.get("repos")
    if not isinstance(repos, list) or not repos:
        return {"error": "repos (list of owner/name) required"}
    verdict = str(args.get("verdict") or "candidate").strip().lower()
    if verdict not in ("candidate", "good", "rejected", "installed", "drafted"):
        return {"error": "verdict must be candidate/good/rejected/installed/drafted"}
    ledger = _load_ledger()
    changed = 0
    for repo in repos[:50]:
        if not isinstance(repo, str) or "/" not in repo:
            continue
        ledger[repo] = {
            "verdict": verdict,
            "reason": str(args.get("reason") or "")[:300],
            "source": str(args.get("source") or "")[:200],
            "checked_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        }
        changed += 1
    _save_ledger(ledger)
    return {"recorded": changed, "total_ledger": len(ledger), "verdict": verdict}


def research_draft_skill(args: dict) -> dict:
    """Stage a SKILL.md draft for human review. Never activates it."""
    name = re.sub(r"[^a-z0-9_-]", "-", str(args.get("name") or "").lower().strip())
    topic = str(args.get("topic") or "").strip()
    if not name:
        return {"error": "name required (lowercase letters/numbers/_/-)"}
    if args.get("confirm_draft") is not True:
        return {"error": "confirm_draft:true required (drafts are staged, not activated)"}
    DRAFTS.mkdir(parents=True, exist_ok=True)
    path = DRAFTS / f"{name}.md"
    when = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    findings = args.get("findings") or []
    lines = [
        "---",
        f"name: {name}",
        f"description: R&D draft for {topic or 'ARX AI'} — staged for review; not activated.",
        "---",
        "",
        f"# {name} (R&D draft)",
        "",
        f"Staged: {when} · Topic: {topic or 'general'}",
        "",
        "## Purpose",
        str(args.get("purpose") or "Write after vetting the candidate."),
        "",
        "## Findings (source-grounded)",
    ]
    for f in findings[:12] if isinstance(findings, list) else []:
        lines.append(f"- {str(f)[:300]}")
    lines += [
        "",
        "## Workflow",
        str(args.get("workflow") or "Discover with topic_scan → vet → stage → report → repeat."),
        "",
        "## Safety",
        "- Draft only: a human must review and copy this to ~/.claude/skills/ before use.",
        "- No secrets, no blind installs, cite sources, label inference vs observation.",
        "",
    ]
    path.write_text("\n".join(lines), encoding="utf-8")
    vet_candidates({"repos": [r for r in (args.get("repos") or []) if isinstance(r, str)],
                    "verdict": "drafted", "reason": name})
    return {"path": str(path), "staged": True, "activated": False,
            "next": "review, then copy to ~/.claude/skills/ if it passes the security audit"}


def research_status(_args: dict = None) -> dict:
    drafts = []
    if DRAFTS.is_dir():
        drafts = [str(p) for p in sorted(DRAFTS.glob("*.md"))]
    ledger = _load_ledger()
    by_verdict: dict[str, int] = {}
    for v in ledger.values():
        key = str(v.get("verdict") or "?")
        by_verdict[key] = by_verdict.get(key, 0) + 1
    return {"drafts": drafts, "draft_count": len(drafts),
            "vetted_repos": len(ledger), "by_verdict": by_verdict,
            "note": "drafts are staged, never auto-activated"}


def get_research_tools():
    return [
        Tool(name="topic_scan", description="Scan a GitHub topic page (api/public/iran-api/trade/osint/mcp/ai/skill/llm/local-ai/iptv) and list its repos with source URL",
             parameters=_schema({"topic": {"type": "string"}}, ["topic"]), safe=True, run=topic_scan),
        Tool(name="vet_candidates", description="Record a vetting verdict/license/reason for candidate repos in the R&D ledger (no installation)",
             parameters=_schema({"repos": {"type": "array"}, "verdict": {"type": "string"}, "reason": {"type": "string"}, "source": {"type": "string"}}, ["repos"]), safe=True, run=vet_candidates),
        Tool(name="research_draft_skill", description="Stage a SKILL.md draft from research findings (confirm_draft:true; never activated automatically)",
             parameters=_schema({"name": {"type": "string"}, "topic": {"type": "string"}, "purpose": {"type": "string"}, "findings": {"type": "array"}, "workflow": {"type": "string"}, "repos": {"type": "array"}, "confirm_draft": {"type": "boolean"}}, ["name"]), safe=False, run=research_draft_skill),
        Tool(name="research_status", description="List staged R&D drafts and vetted-repo ledger counters",
             parameters=_schema({}, []), safe=True, run=research_status),
    ]
