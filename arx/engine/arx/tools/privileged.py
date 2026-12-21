"""Privileged (root) execution with a whitelist + optional local vault.

Design (confirm-first, least-privilege, no secrets in logs or git):

1. `sudo -n` path: commands whose first tokens match sudo-whitelist.json
   run with passwordless sudo. The whitelist is meant to be installed by
   scripts/arx-sudo-setup.sh as a sudoers drop-in. Nothing is stored.

2. Vault path (opt-in, for "full access" as the owner requested): the
   owner writes the sudo password ONCE into ~/.arx/sudo-vault (mode 600,
   created locally, never committed, never printed). When present,
   whitelisted commands fall back to `sudo -S` reading the vault via
   stdin. A "full_access" flag inside the vault file unlocks arbitrary
   `bash -c` commands — every such call still requires an explicit
   per-call confirmation from the user, and the password itself is never
   echoed into results or logs.
"""

import json
import os
import stat
import subprocess
from pathlib import Path
from typing import Any

try:
    from .registry import Tool
except ImportError:  # flat import fallback
    from arx.tools.registry import Tool

VAULT = Path.home() / ".arx" / "sudo-vault"
WHITELIST = Path(__file__).resolve().parent.parent / "data" / "sudo-whitelist.json"

DEFAULT_WHITELIST = [
    "systemctl status",
    "systemctl restart",
    "systemctl start",
    "systemctl stop",
    "journalctl",
    "apt-get install",
    "nvidia-smi",
]

MAX_OUTPUT = 4000


def _schema(properties: dict, required: list) -> dict:
    return {"type": "object", "properties": properties, "required": required}


def _load_whitelist() -> list[str]:
    try:
        data = json.loads(WHITELIST.read_text(encoding="utf-8"))
        if isinstance(data, list):
            return [str(x) for x in data if x]
    except (OSError, ValueError):
        pass
    return DEFAULT_WHITELIST


def _vault_state() -> dict:
    present = VAULT.is_file()
    full = False
    if present:
        try:
            if VAULT.stat().st_mode & 0o077:
                return {"present": True, "insecure_perms": True, "full_access": False,
                        "warning": "vault permissions too open; run: chmod 600 ~/.arx/sudo-vault"}
            head = VAULT.read_text(encoding="utf-8").splitlines()
            full = any(line.strip().lower() == "full_access" for line in head[1:3])
        except OSError:
            return {"present": True, "readable": False, "full_access": False}
    return {"present": present, "full_access": full}


def _sudo_available() -> bool:
    proc = subprocess.run(["sudo", "-n", "true"], capture_output=True, text=True, timeout=8)
    return proc.returncode == 0


def priv_status(_args: dict = None) -> dict:
    return {
        "passwordless_sudo": _sudo_available(),
        "vault": _vault_state(),
        "whitelist": _load_whitelist(),
        "policy": (
            "Whitelisted commands run via sudo -n. With a local vault "
            "(~/.arx/sudo-vault, chmod 600) whitelisted commands fall back to "
            "sudo -S; full_access in the vault enables arbitrary commands, each "
            "still gated by an explicit confirmation."
        ),
    }


def _matches_whitelist(tokens: list[str], whitelist: list[str]) -> str | None:
    joined = " ".join(tokens)
    for entry in whitelist:
        prefix = entry.split()
        if joined == entry or (tokens[: len(prefix)] == prefix and len(tokens) > len(prefix)):
            return entry
        if tokens == prefix:
            return entry
    return None


def priv_run(args: dict) -> dict:
    """Run a command as root. Whitelisted by default; full:true needs vault full_access."""
    command = str(args.get("command") or "").strip()
    if not command:
        return {"error": "command required"}
    tokens = command.split()
    if tokens[0] == "sudo":
        tokens = tokens[1:]
        command = " ".join(tokens)
    if not tokens:
        return {"error": "empty command"}

    full = bool(args.get("full"))
    whitelist = _load_whitelist()
    matched = _matches_whitelist(tokens, whitelist)

    if not matched and not full:
        return {
            "error": "command not whitelisted",
            "command": command,
            "whitelist": whitelist,
            "hint": "extend engine/data/sudo-whitelist.json, or pass full:true (requires vault full_access + confirmation)",
        }
    if full and not _vault_state().get("full_access"):
        return {"error": "full access requested but vault full_access is not enabled"}

    # 1) passwordless sudo first
    proc = subprocess.run(["sudo", "-n"] + tokens, capture_output=True, text=True, timeout=120)
    if proc.returncode == 0 or "incorrect password" not in (proc.stderr or ""):
        if proc.returncode == 0:
            return {
                "command": command,
                "via": "sudo -n",
                "rc": proc.returncode,
                "stdout": (proc.stdout or "")[:MAX_OUTPUT],
                "stderr": (proc.stderr or "")[:MAX_OUTPUT],
            }
        # real command failure — report honestly
        return {
            "command": command,
            "via": "sudo -n",
            "rc": proc.returncode,
            "stdout": (proc.stdout or "")[:MAX_OUTPUT],
            "stderr": (proc.stderr or "")[:MAX_OUTPUT],
        }

    # 2) vault fallback
    if not VAULT.is_file():
        return {"error": "passwordless sudo failed and no vault exists (~/.arx/sudo-vault)", "rc": proc.returncode}
    vault_state = _vault_state()
    if vault_state.get("insecure_perms"):
        return {"error": "vault permissions too open; chmod 600 ~/.arx/sudo-vault first"}
    try:
        # first line of the vault is the credential; piped to sudo -S
        # via stdin, never returned, logged or echoed anywhere.
        with open(VAULT, "r", encoding="utf-8") as fh:
            cred_line = fh.readline().rstrip("\n")
    except OSError:
        return {"error": "vault unreadable"}

    run_tokens = ["sudo", "-S"] + tokens
    if full:
        run_tokens = ["sudo", "-S", "bash", "-c", command]
    proc2 = subprocess.run(
        run_tokens,
        input=cred_line + "\n",
        capture_output=True,
        text=True,
        timeout=180,
    )
    return {
        "command": command,
        "via": "sudo -S (vault)",
        "rc": proc2.returncode,
        "stdout": (proc2.stdout or "")[:MAX_OUTPUT],
        "stderr": (proc2.stderr or "")[:MAX_OUTPUT],
    }


def get_privileged_tools():
    return [
        Tool(
            name="priv_status",
            description="Report passwordless sudo, whitelist and vault state (never secrets)",
            parameters=_schema({}, []),
            safe=True,
            run=priv_status,
        ),
        Tool(
            name="priv_run",
            description=(
                "Run a whitelisted command as root (systemctl/journalctl/apt-get install/nvidia-smi...). "
                "full:true allows arbitrary commands when the local vault enables full_access; "
                "every call requires explicit user confirmation."
            ),
            parameters=_schema(
                {"command": {"type": "string"}, "full": {"type": "boolean"}},
                ["command"],
            ),
            safe=False,
            run=priv_run,
        ),
    ]
