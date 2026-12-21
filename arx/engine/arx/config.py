"""Configuration for ARX AI.

Loads the project ``.env`` (via python-dotenv) and exposes the
configuration constants used across the package.
"""

import os
import sys
import json
import tempfile
from pathlib import Path

try:
    from dotenv import load_dotenv
except ImportError:  # pragma: no cover - dotenv is expected to be installed
    load_dotenv = None

# Project root: <project>/arx/config.py -> <project>
ROOT = Path(__file__).resolve().parent.parent

# Make the project root importable so that modules can be imported
# both as a package (``import arx.core.orchestrator``) and flat
# (``import orchestrator`` with the root on sys.path).
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

if load_dotenv is not None:
    load_dotenv(ROOT / ".env")

# ---------------------------------------------------------------------------
# Environment helpers
# ---------------------------------------------------------------------------

_MASTER_KEY_FILE = Path(os.environ.get("ARX_LITELLM_KEY_FILE", Path.home() / ".config/litellm/master_key"))

LITELLM_URL = "http://127.0.0.1:4000"
LITELLM_KEY = os.environ.get("LITELLM_MASTER_KEY", "")
if not LITELLM_KEY:
    # Fall back to the master key file used by the stack.
    try:
        if _MASTER_KEY_FILE.is_file():
            LITELLM_KEY = _MASTER_KEY_FILE.read_text(encoding="utf-8").strip()
    except OSError:
        pass

OLLAMA_URL = "http://127.0.0.1:11434"

_PREFERENCES_FILE = ROOT / "data" / "runtime-settings.json"
_PROVIDERS_FILE = ROOT / "data" / "providers.json"
try:
    _PREFERENCES = json.loads(_PREFERENCES_FILE.read_text(encoding="utf-8"))
except (OSError, ValueError, TypeError):
    _PREFERENCES = {}

LLM_MODEL = str(_PREFERENCES.get("litellm_model") or os.environ.get("JARVIS_MODEL", "claude-sonnet-4-5"))
OLLAMA_MODEL = str(_PREFERENCES.get("ollama_model") or os.environ.get("JARVIS_OLLAMA_MODEL", "qwen3:4b"))

# OpenCode CLI backend (uses logged-in opencode on this machine)
OPENCODE_BIN = os.environ.get("OPENCODE_BIN", "opencode")
OPENCODE_MODEL = str(_PREFERENCES.get("opencode_model") or os.environ.get("OPENCODE_MODEL", "opencode/iceman-free"))
JARVIS_BACKEND = str(_PREFERENCES.get("backend") or os.environ.get("JARVIS_BACKEND", "auto"))  # auto|opencode|litellm|ollama

HUD_HOST = "127.0.0.1"
HUD_PORT = 17771

# Confirmation policy for unsafe tool calls (JARVIS_CONFIRM):
#   first  - ask once per tool name. After an explicit yes, ToolRegistry
#            remembers the approval for the rest of this process and later
#            calls of the same tool run without asking. A deny is not
#            remembered, so a denied tool asks again next time.
#   always - ask on every unsafe call, even after an earlier yes.
#   auto   - trusted mode: unsafe tools run without asking.
# An unknown value from the environment falls back to "first" here; an
# unknown runtime value is treated as "confirm" by ToolRegistry (fail safe).
CONFIRM_MODE = os.environ.get("JARVIS_CONFIRM", "first")
if CONFIRM_MODE not in ("first", "always", "auto"):
    CONFIRM_MODE = "first"


def save_runtime_preferences(values: dict) -> None:
    """Persist non-secret model preferences with owner-only permissions."""
    allowed = {"backend", "opencode_model", "litellm_model", "ollama_model", "capabilities", "external_fallback"}
    current = dict(_PREFERENCES)
    current.update({key: value for key, value in values.items() if key in allowed})
    _PREFERENCES_FILE.parent.mkdir(parents=True, exist_ok=True)
    fd, temp_path = tempfile.mkstemp(prefix=".runtime-settings-", dir=str(_PREFERENCES_FILE.parent))
    try:
        os.fchmod(fd, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(current, handle, ensure_ascii=False, indent=2)
            handle.write("\n")
        os.replace(temp_path, _PREFERENCES_FILE)
        os.chmod(_PREFERENCES_FILE, 0o600)
    except Exception:
        try:
            os.unlink(temp_path)
        except OSError:
            pass
        raise
    _PREFERENCES.clear()
    _PREFERENCES.update(current)


def get_provider_config(name: str) -> dict:
    """Read one locally stored OpenAI-compatible provider route."""
    try:
        value = json.loads(_PROVIDERS_FILE.read_text(encoding="utf-8"))
        route = value.get(name, {}) if isinstance(value, dict) else {}
        return route if isinstance(route, dict) else {}
    except (OSError, ValueError, TypeError):
        return {}


def save_provider_config(name: str, route: dict) -> None:
    """Store local router endpoint credentials in an ignored owner-only file."""
    allowed = {"9router", "omni_router", "combo", "hermes"}
    if name not in allowed:
        raise ValueError("unsupported provider")
    try:
        routes = json.loads(_PROVIDERS_FILE.read_text(encoding="utf-8"))
        if not isinstance(routes, dict):
            routes = {}
    except (OSError, ValueError, TypeError):
        routes = {}
    routes[name] = {key: route[key] for key in ("base_url", "api_key", "model") if route.get(key)}
    _PROVIDERS_FILE.parent.mkdir(parents=True, exist_ok=True)
    fd, temp_path = tempfile.mkstemp(prefix=".providers-", dir=str(_PROVIDERS_FILE.parent))
    try:
        os.fchmod(fd, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(routes, handle, ensure_ascii=False, indent=2)
            handle.write("\n")
        os.replace(temp_path, _PROVIDERS_FILE)
        os.chmod(_PROVIDERS_FILE, 0o600)
    except Exception:
        try:
            os.unlink(temp_path)
        except OSError:
            pass
        raise

MAX_TOKENS = 32000
LLM_TIMEOUT = int(os.environ.get("JARVIS_LLM_TIMEOUT", "120"))

PIPER_VOICE = os.environ.get(
    "JARVIS_PIPER_VOICE",
    str(ROOT / "models" / "piper" / "fa_IR-amir-medium.onnx"),
)
PIPER_EXE = os.environ.get(
    "JARVIS_PIPER_EXE",
    str(ROOT / ".venv/bin/piper"),
)

DB_PATH = ROOT / "data" / "arx.db"

WHISPER_MODEL = os.environ.get("JARVIS_WHISPER", "tiny")
WHISPER_LANG = os.environ.get("JARVIS_WHISPER_LANG", "fa")

# Full-duplex voice loop (arecord capture, VAD, wake word)
VOICE_ARECORD_DEV = os.environ.get("JARVIS_ARECORD_DEV", "default")
VOICE_WAKE_WORDS = [
    w.strip()
    for w in os.environ.get("JARVIS_WAKE_WORDS", "رایان,ارکس,arx").split(",")
    if w.strip()
]
VOICE_WAKE_REQUIRED = os.environ.get("JARVIS_WAKE_REQUIRED", "1") not in ("0", "false", "no")

WAKE_WORD = os.environ.get("JARVIS_WAKE_WORD", "رایان")
