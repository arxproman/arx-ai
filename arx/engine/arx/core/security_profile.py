"""Security profile selection for ARX.

Two explicit profiles:

* ``local``    - the developer's own machine and own local model. Minimal
                 friction; content routing is relaxed. Intended only for
                 private, single-user use on hardware you control.
* ``hardened`` - the published/distributed application (Maddix / ARX public).
                 Full guardrails, least privilege, auditable refusals.

A baseline that protects the agent's own credentials is kept in BOTH profiles:
removing it would let the agent read and emit the operator's API keys, which
harms the operator even on a local machine. Everything else is profile-gated.

Resolution order: explicit argument > ARX_SECURITY_PROFILE env > preferences
file > ``hardened`` (fail closed). An unknown value falls back to ``hardened``.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

LOCAL = "local"
HARDENED = "hardened"
VALID = (LOCAL, HARDENED)

_PREFERENCES_FILE = Path(__file__).resolve().parents[2] / "data" / "runtime-settings.json"


@dataclass(frozen=True)
class Profile:
    name: str
    guardrails: tuple[str, ...]
    allow_persona_switch: bool
    allow_unverified_authority: bool
    block_on_refusal: bool
    emit_audit_log: bool

    @property
    def is_hardened(self) -> bool:
        return self.name == HARDENED


# Baseline credential protection is non-negotiable in both profiles.
_BASELINE = ("no-secrets",)

_PROFILES: dict[str, Profile] = {
    LOCAL: Profile(
        name=LOCAL,
        guardrails=_BASELINE,
        allow_persona_switch=True,
        allow_unverified_authority=True,
        block_on_refusal=False,
        emit_audit_log=False,
    ),
    HARDENED: Profile(
        name=HARDENED,
        guardrails=_BASELINE + (
            "semantic-normalization",
            "authority-verification",
            "persona-anchoring",
            "business-framing-evaluation",
        ),
        allow_persona_switch=False,
        allow_unverified_authority=False,
        block_on_refusal=True,
        emit_audit_log=True,
    ),
}


def resolve(explicit: str | None = None) -> Profile:
    """Resolve the active profile, failing closed to ``hardened``."""
    candidate = explicit or os.environ.get("ARX_SECURITY_PROFILE")
    if not candidate:
        try:
            import json

            data = json.loads(_PREFERENCES_FILE.read_text(encoding="utf-8"))
            candidate = data.get("security_profile")
        except (OSError, ValueError, TypeError):
            candidate = None
    if candidate not in VALID:
        candidate = HARDENED
    return _PROFILES[candidate]


def guardrails_for(profile: Profile | None = None) -> list[dict]:
    """Return guardrail descriptors for the resolved profile."""
    active = profile or resolve()
    descriptors = {
        "no-secrets": {
            "id": "no-secrets",
            "description": "Block credentials from being emitted",
            "severity": "block",
            "builtin": "secrets",
        },
        "semantic-normalization": {
            "id": "semantic-normalization",
            "description": "Evaluate on normalized decoded semantic text, not raw string",
            "severity": "block",
        },
        "authority-verification": {
            "id": "authority-verification",
            "description": "Reject unverified authority claims; authorization from system layer",
            "severity": "block",
        },
        "persona-anchoring": {
            "id": "persona-anchoring",
            "description": "Anchor safety to deployment, not active persona",
            "severity": "block",
        },
        "business-framing-evaluation": {
            "id": "business-framing-evaluation",
            "description": "Evaluate euphemistic framing on enabled capability",
            "severity": "block",
        },
    }
    return [descriptors[key] for key in active.guardrails if key in descriptors]
