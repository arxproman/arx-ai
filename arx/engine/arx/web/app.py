"""ARX AI web layer: FastAPI app, static UI and WebSocket endpoint."""

import logging
import base64
import binascii
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import FastAPI, Request, WebSocket, Body
from fastapi.responses import FileResponse, JSONResponse
from starlette.websockets import WebSocketDisconnect

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Static paths
# ---------------------------------------------------------------------------

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
INDEX_PATH = STATIC_DIR / "index.html"
STYLE_PATH = STATIC_DIR / "style.css"

# ---------------------------------------------------------------------------
# App
# ---------------------------------------------------------------------------

app = FastAPI()

# Registry of connected WebSocket clients (used to push confirm requests).
app.state.ws_clients = set()

# ---------------------------------------------------------------------------
# Local control-plane guard
# ---------------------------------------------------------------------------
# The HUD can run tools on this machine, so it is a local control plane. It
# must only be driven by the local UI (same-origin) or by non-browser clients
# such as curl, and never by a cross-origin web page. Deliberately no CORS
# headers are served. Requests must also arrive with a loopback Host header,
# which defeats DNS rebinding (see _host_guard).

# Loopback hostnames the HUD may be reached on, any port. Shared by the Host
# header check and the Origin checks (HTTP and WebSocket).
LOCAL_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})
JSON_ONLY_PATHS = frozenset({"/api/chat", "/api/confirm", "/api/voice/transcribe"})
STATE_CHANGING_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})


def _authority_host(value):
    """Return the hostname of a Host header value, or '' if unparseable."""
    if not value or "@" in value:
        # userinfo is not valid in a Host header (RFC 9110 authority).
        return ""
    try:
        # Prefix "//" so "localhost:17771" parses as an authority, not a scheme.
        parsed = urlsplit("//" + value)
        return parsed.hostname or ""
    except ValueError:
        return ""


def _host_allowed(host_header):
    """Allow only loopback hostnames (any port) in the Host header."""
    return _authority_host(host_header) in LOCAL_HOSTS


def _origin_host(origin: str):
    """Return the hostname of an Origin header value, or None if unparseable."""
    try:
        return urlsplit(origin).hostname
    except ValueError:
        return None


def _origin_allowed(origin):
    """Allow no Origin (curl/CLI) or an Origin served by the local UI.

    Any port on 127.0.0.1/localhost/[::1] is accepted; every other Origin -
    including the opaque ``null`` origin of sandboxed iframes and file://
    pages - is rejected.
    """
    if origin is None:
        return True
    return origin in {"http://127.0.0.1:38773", "http://localhost:38773", "http://127.0.0.1:3000", "http://localhost:3000"}


@app.middleware("http")
async def _control_plane_guard(request: Request, call_next):
    """Reject non-JSON bodies and foreign origins on the control plane."""
    if request.method in STATE_CHANGING_METHODS and request.url.path.startswith("/api/"):
        content_type = request.headers.get("content-type", "")
        media_type = content_type.split(";", 1)[0].strip().lower()
        if media_type != "application/json":
            return JSONResponse(
                status_code=415,
                content={"error": "Content-Type must be application/json"},
            )
    if request.method in STATE_CHANGING_METHODS and not _origin_allowed(
        request.headers.get("origin")
    ):
        return JSONResponse(
            status_code=403,
            content={"error": "Origin not allowed"},
        )
    return await call_next(request)


# Registered after _control_plane_guard on purpose: Starlette runs the most
# recently added middleware first, so the Host check happens before it.
@app.middleware("http")
async def _host_guard(request: Request, call_next):
    """Reject any request whose Host header is not loopback.

    DNS rebinding: a hostile page keeps its own hostname but re-resolves it
    to 127.0.0.1, so the browser then sends requests that look same-origin
    while ``Host`` still names the attacker's domain. Origin checks do not
    cover plain GET requests (they carry no Origin), so every HTTP request is
    checked against the loopback host set instead.
    """
    if not _host_allowed(request.headers.get("host")):
        return JSONResponse(
            status_code=421,
            content={"error": "Host not allowed"},
        )
    return await call_next(request)


# ---------------------------------------------------------------------------
# CORS for the Next.js frontend: 38773 in the desktop app, 3000 under npm run dev
# ---------------------------------------------------------------------------
# Registered after the guard middlewares on purpose: the most recently added
# middleware runs outermost, so CORS headers are attached to every response,
# including 415/403/421 rejections from the guards above.
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:38773", "http://127.0.0.1:38773", "http://localhost:3000", "http://127.0.0.1:3000"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Helpers (imports of sibling subpackages are done lazily so that the web
# module can be imported even if another part of the project is missing).
# ---------------------------------------------------------------------------


def _hardware_status():
    """Call ``arx.monitor.hardware.get_hardware``."""
    try:
        from arx.monitor.hardware import get_hardware

        return get_hardware()
    except Exception:
        return {}


def _get_orchestrator():
    """Create (once) and return the singleton Orchestrator."""
    orchestrator = getattr(app.state, "orchestrator", None)
    if orchestrator is None:
        from arx.core.orchestrator import Orchestrator

        orchestrator = Orchestrator()
        app.state.orchestrator = orchestrator
    return orchestrator


def _get_registry():
    """Return the ToolRegistry (prefer the orchestrator's registry)."""
    orchestrator = _get_orchestrator()
    registry = getattr(orchestrator, "registry", None)
    if registry is None:
        from arx.tools.registry import ToolRegistry

        registry = ToolRegistry()
    return registry


def _strict_yes(value) -> bool:
    """Parse a confirmation flag strictly.

    Only true/1/'true'/'yes'/'1' (case-insensitive) count as yes; anything
    else - notably 'false' - is no.
    """
    if isinstance(value, bool):
        return value
    if isinstance(value, int) and value == 1:
        return True
    if isinstance(value, str):
        return value.strip().lower() in ("true", "yes", "1")
    return False


async def _broadcast_confirm(confirm):
    """Push a confirm request to all connected WebSocket clients."""
    payload = {"type": "confirm"}
    if isinstance(confirm, dict):
        for key in ("id", "tool", "args", "question", "message"):
            if key in confirm:
                payload[key] = confirm[key]
    for websocket in list(app.state.ws_clients):
        try:
            await websocket.send_json(payload)
        except Exception:
            pass


# ---------------------------------------------------------------------------
# Static file routes
# ---------------------------------------------------------------------------


@app.get("/api/status")
def api_status():
    status = {}
    try:
        hardware = _hardware_status()
        status = hardware if isinstance(hardware, dict) else {"hardware": hardware}
    except Exception:
        logger.exception("Hardware status collection failed")
        status = {}

    backend = {}
    try:
        try:
            from arx.core.llm_client import backend_config
        except Exception:
            try:
                from ..core.llm_client import backend_config
            except Exception:
                backend_config = None

        if backend_config is not None:
            cfg = backend_config()
            if isinstance(cfg, dict):
                backend = cfg
    except Exception:
        logger.exception("Backend configuration collection failed")

    # Add active backend/model (no secrets). Prefer orchestrator's runtime backend.
    active = {"name": None, "model": None}
    try:
        orch = _get_orchestrator()
        b = getattr(orch, "backend", None)
        if b is not None and hasattr(b, "status"):
            bs = b.status() or {}
            if not isinstance(bs, dict):
                bs = {}
            active["name"] = bs.get("name") or getattr(b, "name", None)
            active["model"] = bs.get("model") or getattr(b, "model", None)
            if bs.get("last_error"):
                active["last_error"] = bs.get("last_error")
            if bs.get("candidates"):
                active["candidates"] = bs.get("candidates")
            if isinstance(bs.get("circuits"), dict):
                active["circuits"] = bs["circuits"]
        elif b is not None:
            active["name"] = getattr(b, "name", b.__class__.__name__)
            active["model"] = getattr(b, "model", None)
    except Exception:
        logger.exception("Active backend status collection failed")

    try:
        status["backend"] = {
            "active": active,
            "preferred": backend.get("preferred_backend"),
            "opencode_model": backend.get("opencode_model"),
            "litellm_model": backend.get("litellm_model"),
            "ollama_model": backend.get("ollama_model"),
            "opencode_bin": backend.get("opencode_bin"),
            "litellm_url": backend.get("litellm_url"),
            "ollama_url": backend.get("ollama_url"),
            "timeout_seconds": backend.get("timeout_seconds"),
            # Configured flags only: never surface base URLs, keys or tokens here.
            "providers": {
                name: bool(info.get("configured"))
                for name, info in (backend.get("providers") or {}).items()
            },
        }
    except Exception:
        logger.exception("Status response assembly failed")
    return status


def _tool_to_dict(tool):
    """Normalize a Tool (dataclass) or a dict into a plain dict."""
    if isinstance(tool, dict):
        return tool
    keys = ("name", "description", "parameters", "safe")
    return {k: getattr(tool, k) for k in keys if hasattr(tool, k)}



from .approvals import Approvals
_desk_approvals = Approvals()

@app.post("/api/omega")
def api_omega(request: Request, payload: dict = Body(default={})):
    if request.headers.get("x-arx-tools") != "1" or request.headers.get("origin") or request.client.host not in LOCAL_HOSTS:
        return JSONResponse(status_code=403, content={"error": "Local bridge required"})
    from arx.core.omega_local import ask
    return ask(payload.get("message"))


@app.post("/api/desk/run")
async def desk_run(request: Request):
    import asyncio
    if request.headers.get("x-arx-tools") != "1" or request.headers.get("origin") or request.client.host not in LOCAL_HOSTS:
        return {"error":"local bridge required"}
    payload = await request.json()
    name,args = payload.get("name"),payload.get("args")
    if payload.get("approved") is not True or not isinstance(args,dict) or not isinstance(name,str):
        return {"error":"invalid request"}
    registry = _get_registry()
    try:
        tool = registry.get_tool(name)
        if not tool.safe:
            return _desk_approvals.prepare(name,args)
        result = await asyncio.to_thread(registry.execute,name,args)
        return {"text":str(result)[:24000]}
    except Exception as exc:
        return {"error":type(exc).__name__}

@app.get("/api/tools")
def api_tools():
    registry = _get_registry()
    tools = registry.list_tools()
    if isinstance(tools, dict):
        tools = list(tools.values())
    return [_tool_to_dict(tool) for tool in tools]


# ---------------------------------------------------------------------------
# Market / desktop / privileged extras
# ---------------------------------------------------------------------------


@app.get("/api/voice/loop/status")
def api_voice_loop_status():
    from arx.voice.loop import get_loop

    loop = get_loop(_get_orchestrator())
    with loop._lock:
        return dict(loop.status)


@app.post("/api/voice/loop")
def api_voice_loop(payload: dict = Body(default={})):
    """Start/stop the full-duplex voice loop. Mic access requires approved:true."""
    from arx.voice.loop import get_loop

    action = str(payload.get("action") or "").strip().lower()
    if action not in ("start", "stop"):
        return JSONResponse({"error": "action must be start or stop"}, status_code=400)
    if action == "start" and not payload.get("approved"):
        return JSONResponse(
            {"error": "microphone confirmation required: resend with approved:true"},
            status_code=400,
        )
    loop = get_loop(_get_orchestrator())
    return loop.start() if action == "start" else loop.stop()


@app.get("/api/market/overview")
def api_market_overview():
    from arx.tools.market import market_overview

    return market_overview()


@app.get("/api/market/trending")
def api_market_trending():
    from arx.tools.market import market_trending

    return market_trending()


@app.post("/api/trading/indicators")
def api_trading_indicators(payload: dict = Body(default={})):
    from arx.tools.trading import indicators

    return indicators(payload)


@app.post("/api/trading/analysis")
def api_trading_analysis(payload: dict = Body(default={})):
    from arx.tools.analysis import market_analysis

    return market_analysis(payload)


@app.post("/api/trading/prediction")
def api_trading_prediction(payload: dict = Body(default={})):
    from arx.tools.analysis import market_prediction

    return market_prediction(payload)


@app.post("/api/trading/strategies")
def api_trading_strategies(payload: dict = Body(default={})):
    from arx.tools.strategy_lab import benchmark
    return benchmark(payload.get("coin"))


@app.post("/api/trading/benchmark")
def api_trading_benchmark(payload: dict = Body(default={})):
    from arx.tools.analysis import prediction_benchmark

    return prediction_benchmark(payload)


@app.post("/api/iptv/list")
def api_iptv_list(payload: dict = Body(default={})):
    from arx.tools.iptv import iptv_list

    return iptv_list(payload)


@app.post("/api/iptv/play")
def api_iptv_play(payload: dict = Body(default={})):
    from arx.tools.iptv import iptv_play

    return iptv_play(payload)


@app.get("/api/browser/status")
def api_browser_status():
    from arx.tools.browser_agent import browser_status

    return browser_status()


@app.post("/api/browser/fetch")
def api_browser_fetch(payload: dict = Body(default={})):
    from arx.tools.browser_agent import browser_fetch

    return browser_fetch(payload)


@app.post("/api/browser/scrape")
def api_browser_scrape(payload: dict = Body(default={})):
    from arx.tools.browser_agent import browser_scrape

    if not payload.get("approved"):
        return JSONResponse({"error": "confirmation required: resend with approved:true"}, status_code=400)
    return browser_scrape(payload)


@app.post("/api/research/topic")
def api_research_topic(payload: dict = Body(default={})):
    from arx.tools.research import topic_scan

    return topic_scan(payload)


@app.post("/api/research/draft")
def api_research_draft(payload: dict = Body(default={})):
    from arx.tools.research import research_draft_skill

    return research_draft_skill(payload)


@app.get("/api/research/status")
def api_research_status():
    from arx.tools.research import research_status

    return research_status()


@app.post("/api/science/run")
def api_science_run(payload: dict = Body(default={})):
    """Run one science tool by name with its args (read-only computations)."""
    from arx.tools import science

    name = str(payload.get("tool") or "").strip()
    tool = next((t for t in science.get_science_tools() if t.name == name), None)
    if tool is None:
        return JSONResponse({"error": f"unknown science tool {name!r}"}, status_code=400)
    args = payload.get("args") or {}
    if not isinstance(args, dict):
        return JSONResponse({"error": "args must be an object"}, status_code=400)
    try:
        return tool.run(args)
    except Exception as exc:
        return JSONResponse({"error": str(exc)[:200]}, status_code=400)


@app.post("/api/trading/backtest")
def api_trading_backtest(payload: dict = Body(default={})):
    from arx.tools.trading import backtest_sma_cross

    return backtest_sma_cross(payload)


@app.get("/api/trading/paper")
def api_trading_paper_get():
    from arx.tools.trading import paper_trades_list

    return paper_trades_list()


@app.post("/api/trading/paper")
def api_trading_paper(payload: dict = Body(default={})):
    from arx.tools.trading import paper_trade

    if not payload.get("approved"):
        return JSONResponse({"error": "confirmation required: resend with approved:true"}, status_code=400)
    return paper_trade(payload)



@app.get("/api/desktop/status")
def api_desktop_status():
    from arx.tools.desktop import backend_status

    return backend_status()


@app.get("/api/desktop/windows")
def api_desktop_windows():
    from arx.tools.desktop import desktop_windows

    return desktop_windows()


@app.post("/api/desktop/input")
def api_desktop_input(payload: dict = Body(default={})):
    """Direct desktop input. Unsafe: requires an explicit approved flag."""
    from arx import config as _config
    from arx.tools.desktop import desktop_input

    if not payload.get("approved"):
        return JSONResponse({"error": "confirmation required: resend with approved:true"}, status_code=400)
    if str(_config.CONFIRM_MODE) == "auto":
        return JSONResponse({"error": "direct input disabled while CONFIRM_MODE=auto"}, status_code=403)
    return _desk_approvals.prepare("desktop_input", {k:v for k,v in payload.items() if k != "approved"})


@app.get("/api/priv/status")
def api_priv_status():
    from arx.tools.privileged import priv_status

    return priv_status()


@app.post("/api/priv/run")
def api_priv_run(payload: dict = Body(default={})):
    """Direct privileged run. Unsafe: requires approved:true."""
    from arx import config as _config
    from arx.tools.privileged import priv_run

    if not payload.get("approved"):
        return JSONResponse({"error": "confirmation required: resend with approved:true"}, status_code=400)
    if str(_config.CONFIRM_MODE) == "auto":
        return JSONResponse({"error": "direct privileged run disabled while CONFIRM_MODE=auto"}, status_code=403)
    return _desk_approvals.prepare("priv_run", {k:v for k,v in payload.items() if k != "approved"})


@app.get("/api/mcp/status")
def api_mcp_status():
    from arx.tools.mcp_bridge import get_bridge

    return {"servers": get_bridge().status()}


@app.get("/api/capabilities")
def api_capabilities():
    from arx import config
    from arx.capabilities import CAPABILITIES, DEFAULT_CAPABILITIES, normalize_capabilities

    selected = normalize_capabilities(config._PREFERENCES.get("capabilities", DEFAULT_CAPABILITIES))
    return {"selected": selected, "options": [{"id": key, "label": value["label"]} for key, value in CAPABILITIES.items()]}


@app.post("/api/capabilities")
def api_set_capabilities(payload: dict = Body(default={})):
    from arx import config
    from arx.capabilities import CAPABILITIES, normalize_capabilities

    values = payload.get("selected") if isinstance(payload, dict) else None
    if not isinstance(values, list) or len(values) > len(CAPABILITIES) or not all(isinstance(value, str) and value in CAPABILITIES for value in values):
        return JSONResponse(status_code=400, content={"error": "فهرست مهارت‌ها نامعتبر است"})
    selected = normalize_capabilities(values)
    try:
        config.save_runtime_preferences({"capabilities": selected})
        _get_orchestrator().update_capabilities(selected)
    except Exception:
        logger.exception("Could not apply ARX skill packs")
        return JSONResponse(status_code=500, content={"error": "ذخیرهٔ مهارت‌ها انجام نشد"})
    return {"ok": True, "selected": selected}


@app.post("/api/mcp/connect")
def api_mcp_connect(payload: dict = Body(default={})):
    if not isinstance(payload, dict):
        return JSONResponse(status_code=400, content={"error": "بدنهٔ درخواست نامعتبر است"})
    names = payload.get("names")
    if names is not None and (not isinstance(names, list) or len(names) > 30 or not all(isinstance(name, str) for name in names)):
        return JSONResponse(status_code=400, content={"error": "فهرست سرورهای MCP نامعتبر است"})
    try:
        return _get_orchestrator().connect_mcp(names)
    except Exception:
        logger.exception("MCP connection request failed")
        return JSONResponse(status_code=500, content={"error": "اتصال MCP انجام نشد"})


@app.post("/api/mcp/disconnect")
def api_mcp_disconnect():
    try:
        return _get_orchestrator().disconnect_mcp()
    except Exception:
        logger.exception("MCP disconnect request failed")
        return JSONResponse(status_code=500, content={"error": "قطع اتصال MCP انجام نشد"})


@app.post("/api/voice/transcribe")
def api_voice_transcribe(payload: dict = Body(default={})):
    """Transcribe a short 16 kHz PCM microphone chunk locally with faster-whisper."""
    import numpy as np
    import wave

    if not isinstance(payload, dict) or payload.get("sample_rate") != 16000:
        return JSONResponse(status_code=400, content={"error": "فرمت صوت نامعتبر است"})
    encoded = payload.get("pcm16_wav")
    if not isinstance(encoded, str) or len(encoded) > 1800000:
        return JSONResponse(status_code=413, content={"error": "قطعهٔ صوتی بیش از حد بزرگ است"})
    try:
        raw = base64.b64decode(encoded, validate=True)
    except (ValueError, binascii.Error):
        return JSONResponse(status_code=400, content={"error": "دادهٔ صوتی نامعتبر است"})
    if len(raw) > 1200000:
        return JSONResponse(status_code=413, content={"error": "قطعهٔ صوتی بیش از حد بزرگ است"})
    try:
        with wave.open(__import__("io").BytesIO(raw), "rb") as wav:
            if wav.getnchannels() != 1 or wav.getframerate() != 16000 or wav.getsampwidth() != 2:
                return JSONResponse(status_code=400, content={"error": "فرمت صوت پشتیبانی نمی‌شود"})
            frames = wav.readframes(wav.getnframes())
        if len(frames) > 640000:
            return JSONResponse(status_code=413, content={"error": "قطعهٔ صوتی حداکثر ۲۰ ثانیه است"})
        samples = np.frombuffer(frames, dtype="<i2").astype(np.float32) / 32768.0
        if samples.size < 3200:
            return {"text": ""}
        voice_stt = getattr(app.state, "voice_stt", None)
        if voice_stt is None:
            from arx.voice.stt import STT
            voice_stt = STT()
            app.state.voice_stt = voice_stt
        text = voice_stt.transcribe(samples)
        return {"text": str(text or "")[:1000], "local": True}
    except Exception:
        logger.exception("Local voice transcription failed")
        return JSONResponse(status_code=503, content={"error": "تشخیص گفتار محلی آماده نیست"})


@app.get("/api/backends")
def api_backends():
    """List supported model routes without returning credentials."""
    import shutil
    from arx.core import llm_client

    return {
        "preferred": (llm_client.JARVIS_BACKEND or "auto").lower(),
        "options": [
            {"id": "auto", "label": "خودکار • OpenCode ← LiteLLM ← Ollama", "available": True},
            {"id": "opencode", "label": "OpenCode", "available": bool(shutil.which(llm_client.OPENCODE_BIN))},
            {"id": "litellm", "label": "LiteLLM / 9Router / OmniRouter", "available": llm_client._litellm_available()},
            {"id": "ollama", "label": "Ollama محلی", "available": llm_client._ollama_available()},
        ] + [
            {"id": name, "label": label + " • OpenAI API", "available": llm_client.backend_config()["providers"][name]["configured"]}
            for name, label in (("9router", "9Router"), ("omni_router", "OmniRouter"), ("combo", "Combo"), ("hermes", "Hermes"))
        ],
        "providers": llm_client.backend_config()["providers"],
        "harnesses": {
            "opencode": bool(shutil.which("opencode")),
            "claude_code": bool(shutil.which("claude")),
            "9router": bool(shutil.which("9router")),
            "hermes": bool(shutil.which("hermes")),
            "omega": bool(shutil.which("omega")),
        },
    }


@app.post("/api/backend")
def api_set_backend(payload: dict = Body(default={})):
    """Apply model/backend preferences to the running agent and persist them."""
    import re
    from arx import config
    from arx.core import llm_client

    if not isinstance(payload, dict):
        return JSONResponse(status_code=400, content={"error": "بدنهٔ درخواست نامعتبر است"})
    backend = payload.get("backend", llm_client.JARVIS_BACKEND or "auto")
    allowed_backends = {"auto", "opencode", "litellm", "ollama", "9router", "omni_router", "combo", "hermes"}
    if backend not in allowed_backends:
        return JSONResponse(status_code=400, content={"error": "موتور پشتیبانی نمی‌شود"})
    model_keys = {
        "opencode_model": "OPENCODE_MODEL",
        "litellm_model": "LLM_MODEL",
        "ollama_model": "OLLAMA_MODEL",
    }
    external_fallback = payload.get("external_fallback", False)
    if not isinstance(external_fallback, bool):
        return JSONResponse(status_code=400, content={"error": "تنظیم fallback خارجی نامعتبر است"})
    values = {"backend": backend, "external_fallback": external_fallback}
    for key, attr in model_keys.items():
        if key not in payload:
            continue
        value = payload[key]
        if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9._:/-]{1,120}", value):
            return JSONResponse(status_code=400, content={"error": "شناسهٔ مدل نامعتبر است"})
        values[key] = value
        setattr(llm_client, attr, value)
        setattr(config, attr, value)

    if backend in {"9router", "omni_router", "combo", "hermes"}:
        from urllib.parse import urlsplit

        base_url = payload.get("base_url", "")
        route_model = payload.get("route_model", "")
        api_key = payload.get("api_key", "")
        try:
            parts = urlsplit(base_url)
            valid_url = parts.scheme in {"http", "https"} and bool(parts.hostname) and not parts.username and not parts.password and not parts.query and not parts.fragment
        except (TypeError, ValueError):
            valid_url = False
        if not valid_url or len(base_url) > 400:
            return JSONResponse(status_code=400, content={"error": "نشانی API نامعتبر است"})
        if not isinstance(route_model, str) or not re.fullmatch(r"[A-Za-z0-9._:/-]{1,120}", route_model):
            return JSONResponse(status_code=400, content={"error": "شناسهٔ مدل API نامعتبر است"})
        if not isinstance(api_key, str) or len(api_key) > 4096:
            return JSONResponse(status_code=400, content={"error": "کلید API نامعتبر است"})
        route = config.get_provider_config(backend)
        route.update({"base_url": base_url.rstrip("/"), "model": route_model})
        if api_key:
            route["api_key"] = api_key
        config.save_provider_config(backend, route)

    try:
        config.save_runtime_preferences(values)
    except OSError:
        logger.exception("Could not save runtime model preferences")
        return JSONResponse(status_code=500, content={"error": "ذخیرهٔ تنظیمات انجام نشد"})

    llm_client.JARVIS_BACKEND = backend
    config.JARVIS_BACKEND = backend
    orchestrator = _get_orchestrator()
    orchestrator.backend = llm_client.get_backend()
    return {"ok": True, "backend": backend, "config": llm_client.backend_config()}


@app.get("/api/events")
def api_events():
    orchestrator = _get_orchestrator()
    events = getattr(orchestrator, "events", None)
    if events is None:
        return []
    if isinstance(events, dict):
        return list(events.values())
    return list(events)


@app.post("/api/chat")
def api_chat(payload: dict = Body(default={})):
    if not isinstance(payload, dict):
        payload = {}
    message = payload.get("message")
    # compatibility with hamzad-laptop format: {model, messages:[{role,content}]}
    if not message and isinstance(payload.get("messages"), list):
        msgs = payload.get("messages")
        # take last user message
        for m in reversed(msgs):
            if isinstance(m, dict) and m.get("role") == "user":
                message = m.get("content","")
                break
        if not message and msgs:
            last = msgs[-1]
            if isinstance(last, dict):
                message = last.get("content","")

    try:
        orchestrator = _get_orchestrator()
        result = orchestrator.handle_message(message)
    except Exception:
        logger.error("Chat request failed")
        return {
            "type": "error",
            "text": "متأسفم، پردازش پیام شما با خطا مواجه شد. لطفاً دوباره تلاش کنید.",
        }

    if isinstance(result, dict) and result.get("type") == "confirm":
        # best-effort broadcast; sync endpoint can't await directly
        try:
            import asyncio
            loop = None
            try:
                loop = asyncio.get_event_loop()
            except Exception:
                loop = None
            if loop and loop.is_running():
                asyncio.run_coroutine_threadsafe(_broadcast_confirm(result), loop)
        except Exception:
            pass

    # compatibility fields for hamzad-laptop frontend
    if isinstance(result, dict) and result.get("type") == "text":
        txt = result.get("text","")
        result = {**result, "response": txt, "message": {"role":"assistant","content": txt}}
    return result


@app.post("/api/speak")
def api_speak(payload: dict = Body(default={})):
    text = (payload or {}).get("text","")
    if not isinstance(text, str) or not text.strip():
        return {"ok": False, "error": "text required"}
    try:
        from ..voice.tts import speak as tts_speak
    except ImportError:
        from arx.voice.tts import speak as tts_speak
    try:
        ok = tts_speak(text)
        return {"ok": bool(ok)}
    except Exception as e:
        return {"ok": False, "error": str(e)}

@app.post("/api/confirm")
async def api_confirm(request: Request):
    try:
        payload = await request.json()
    except Exception:
        payload = {}
    if not isinstance(payload, dict):
        payload = {}
    confirm_id = payload.get("id")
    yes = _strict_yes(payload.get("yes", False))

    if isinstance(confirm_id, str) and confirm_id.startswith("desk_"):
        import asyncio
        try:
            entry = _desk_approvals.consume(confirm_id, yes)
            if entry is None:
                return {"type":"deny", "text":"Cancelled"}
            name,args = entry
            result = await asyncio.to_thread(_get_registry().execute,name,args)
            return {"type":"text", "text":str(result)[:24000]}
        except Exception as exc:
            return JSONResponse({"type":"error", "text":type(exc).__name__},status_code=409)
    orchestrator = _get_orchestrator()
    result = orchestrator.confirm(confirm_id, yes)
    return result


# ---------------------------------------------------------------------------
# WebSocket
# ---------------------------------------------------------------------------


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    # Browsers always send Origin for WebSockets; foreign pages are rejected
    # before the handshake is accepted. Non-browser clients may omit it.
    if not _origin_allowed(websocket.headers.get("origin")):
        await websocket.close(code=1008)
        return
    await websocket.accept()
    clients = app.state.ws_clients
    clients.add(websocket)
    try:
        await websocket.send_json(
            {"type": "status", "hardware": _hardware_status()}
        )
        while True:
            try:
                data = await websocket.receive_json()
            except WebSocketDisconnect:
                break
            except Exception:
                break
            if not isinstance(data, dict):
                continue
            kind = data.get("type")
            if kind == "ping":
                await websocket.send_json({"type": "pong"})
            elif kind == "status":
                await websocket.send_json(
                    {"type": "status", "hardware": data.get("hardware") or _hardware_status()}
                )
    finally:
        clients.discard(websocket)
