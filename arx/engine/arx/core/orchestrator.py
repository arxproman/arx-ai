"""ARX AI orchestrator: wires backend, conversation and tools together."""

import html
import json
import logging
import re
from pathlib import Path

try:
    from .. import config as _config
    from ..tools.registry import Tool, ToolRegistry
    from ..tools.system import get_system_tools
    from .context import Conversation
    from .llm_client import get_backend
except ImportError:  # flat import fallback
    import arx.config as _config
    from arx.tools.registry import Tool, ToolRegistry
    from arx.tools.system import get_system_tools
    from arx.core.context import Conversation
    from arx.core.llm_client import get_backend

PERSONA_PATH = Path(__file__).resolve().parent.parent / "persona.txt"

DEFAULT_PERSONA = (
    "تو 'رایان' (ARX) همزاد دیجیتال کاربر هستی. "
    "وقتی کاربر نام 'رایان' را صدا زد، پاسخ بده. "
    "کاربر شهودی، احساسی و واقع‌گراست و تو کاملا منطقی، علمی و داده‌محور. "
    "همیشه وضعیت لحظه‌ای او را بازتاب بده."
)

SYSTEM_RULES = (
    "اگر می‌خواهی ابزار را اجرا کنی، پاسخ دقیقاً JSON بده: {\"tool\": \"<name>\", \"args\": {...}}. "
    "در غیر این صورت پاسخ متن خالص بده. "
    "اگر token_estimate بیش از حد شد، گفتگو را trim کن."
)

_MAX_STEPS = 5

logger = logging.getLogger(__name__)

# Friendly Persian message shown when the LLM backend fails. Technical detail
# is logged, never shown to the user.
BACKEND_ERROR_TEXT = "متأسفم، ارتباط با مدل زبانی برقرار نشد. لطفاً چند لحظه بعد دوباره تلاش کنید."

_FENCE_RE = re.compile(r"```[ \t]*(?:json)?[ \t]*\n?(.*?)```", re.I | re.S)
_JSON_DECODER = json.JSONDecoder()


def _load_persona() -> str:
    try:
        text = PERSONA_PATH.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return DEFAULT_PERSONA
    match = re.search(r'<p id="personaText">(.*?)</p>', text, re.S)
    if not match:
        return DEFAULT_PERSONA
    inner = re.sub(r"<[^>]+>", "", match.group(1))
    return html.unescape(inner).strip()


def _tool_request_from_obj(obj):
    """Return {"name": str, "args": dict} if ``obj`` is an explicit tool request."""
    if not isinstance(obj, dict):
        return None
    # Shape: {"tool_call": {...}}
    if isinstance(obj.get("tool_call"), dict):
        obj = obj["tool_call"]
    name = obj.get("tool") or obj.get("name")
    if not isinstance(name, str) or not name.strip():
        return None
    # Only accept explicit tool-request shapes to avoid false positives.
    if not any(key in obj for key in ("tool", "name", "function")):
        return None
    args = obj.get("args", obj.get("arguments", {}))
    if args is None:
        # Some models emit {"tool":"x"} with no args.
        args = {}
    if isinstance(args, str):
        try:
            args = json.loads(args)
        except (ValueError, TypeError):
            return None
    if not isinstance(args, dict):
        return None
    return {"name": name.strip(), "args": args}


def _parse_tool_call_from_text(content: str):
    """Best-effort bridge: extract a tool call from plain-text model output.

    Accepts {"tool": "name", "args": {...}} / {"name": "...", "args": {...}}
    (also ``arguments`` and a nested {"tool_call": {...}} shape), either as
    the whole message, inside a ```json fence, or embedded in prose. Returns
    {"name": str, "args": dict} or None. The tool name is NOT validated here;
    the orchestrator checks it against the registry before routing.
    """
    if not isinstance(content, str):
        return None
    text = content.strip()
    if not text:
        return None
    candidates = []
    # Fenced blocks first (```json ... ```), then the raw text.
    for match in _FENCE_RE.finditer(text):
        block = match.group(1).strip()
        if block:
            candidates.append(block)
    candidates.append(text)
    # Balanced JSON objects embedded in prose; raw_decode handles nesting.
    for index, char in enumerate(text):
        if char != "{":
            continue
        try:
            obj, _end = _JSON_DECODER.raw_decode(text[index:])
        except ValueError:
            continue
        candidates.append(obj)
    for cand in candidates:
        obj = cand
        if isinstance(cand, str):
            try:
                obj = json.loads(cand)
            except (ValueError, TypeError):
                continue
        parsed = _tool_request_from_obj(obj)
        if parsed is not None:
            return parsed
    return None


def build_system_prompt() -> str:
    persona = _load_persona()
    # keep prompt short for 7B/local speed
    short = "تو رایان هستی (دستیار محلی). نامت رایان است. فارسی کوتاه و شفاف جواب بده. اگر ابزار لازم بود فقط JSON بده: {\"tool\":\"<name>\",\"args\":{...}} وگرنه متن plain. ابزارها: health,gpu_status,ram_status,disk_status,cpu_status,time_now,web_fetch,audio_status,battery_status,net_status,sensors_status,detect_faces,list_files,read_file,run_command,write_file,kill_process,open_url,market_overview,market_trending,market_history,market_analysis,market_prediction,prediction_benchmark,quant_indicators,csv_ohlcv_import,backtest_sma_cross,paper_trade,paper_trades_list,iptv_list,iptv_play,browser_status,browser_fetch,browser_scrape,topic_scan,vet_candidates,research_draft_skill,research_status,element_lookup,bohr_energy,de_broglie,particle_in_box,uncertainty,binding_energy,radioactive_decay,kinematics,projectile,ideal_gas,solve_quadratic,prime_factor,gcd_lcm,logic_truth,desktop_status,desktop_windows,desktop_screenshot,desktop_input,priv_status,priv_run. برای مشکل صدا/میکروفن اول audio_status را بررسی کن. برای قیمت لحظه‌ای بازار market_overview را صدا بزن. برای کنترل ماوس/کیبورد desktop_input و برای کار root فقط priv_run با تایید کاربر."
    try:
        from ..capabilities import capability_prompt, normalize_capabilities
        active = normalize_capabilities(_config._PREFERENCES.get("capabilities"))
        skills = capability_prompt(active)
    except Exception:
        skills = ""
    return short + "\n\n" + persona[:500] + ("\n\n" + skills if skills else "")


class Orchestrator:
    def __init__(self, backend=None):
        if backend is None:
            backend = get_backend()
        self.backend = backend
        self.conv = Conversation()
        self.registry = ToolRegistry()
        self.events = []
        self.pending = {}
        # Monotonic id source: ids must stay unique even after a pending entry
        # is confirmed/denied and removed (len(self.pending) could collide).
        self._confirm_seq = 0
        self.max_steps = _MAX_STEPS
        for tool in get_system_tools():
            self.registry.register(tool)
        from ..tools.market import get_market_tools
        from ..tools.desktop import get_desktop_tools
        from ..tools.privileged import get_privileged_tools
        from ..tools.trading import get_trading_tools
        from ..tools.analysis import get_analysis_tools
        from ..tools.iptv import get_iptv_tools
        from ..tools.browser_agent import get_browser_tools
        from ..tools.research import get_research_tools
        from ..tools.science import get_science_tools
        from ..tools.tradelab_bridge import get_tradelab_tools
        from ..tools.security_ops import get_security_tools
        for tool in (*get_market_tools(), *get_desktop_tools(), *get_privileged_tools(), *get_trading_tools(), *get_analysis_tools(), *get_iptv_tools(), *get_browser_tools(), *get_research_tools(), *get_science_tools(), *get_tradelab_tools(), *get_security_tools()):
            self.registry.register(tool)
        self.conv.add("system", build_system_prompt())

    # ------------------------------------------------------------------
    # internals
    # ------------------------------------------------------------------

    def local_jobs(self, workspace):
        """Open the durable local clock-report workflow for a trusted workspace."""
        from .local_jobs import LocalJobs
        return LocalJobs(workspace, self.registry.get_tool("time_now"))

    def _question_for(self, tool_name: str, args: dict) -> str:
        return "آیا ابزار %s با آرگومان %s را اجرا کنی؟" % (tool_name, json.dumps(args, ensure_ascii=False))

    def connect_mcp(self, names=None):
        """Connect selected local MCP servers and expose tools behind confirmations."""
        from ..tools.mcp_bridge import get_bridge

        bridge = get_bridge()
        servers = bridge.connect(names)
        tools = bridge.list_tools()
        for tool in tools:
            self.registry.register(tool)
        if tools:
            names = ", ".join(tool.name for tool in tools)
            self.conv.add(
                "system",
                "MCP tools are available through the ARX confirmation harness. "
                "Use only when relevant; every MCP tool call requires user approval. " + names,
            )
        self.events.append({"type": "mcp", "text": "%d MCP tools discovered" % len(tools)})
        return {"servers": servers, "tools": [tool.name for tool in tools]}

    def update_capabilities(self, values):
        """Refresh the root system message after the user changes skill packs."""
        if self.conv._messages:
            self.conv._messages[0] = {"role": "system", "content": build_system_prompt()}

    def disconnect_mcp(self):
        """Close MCP sessions and remove their tool adapters from this registry."""
        from ..tools.mcp_bridge import get_bridge

        get_bridge().disconnect()
        removed = [name for name in self.registry._tools if name.startswith("mcp__")]
        for name in removed:
            self.registry._tools.pop(name, None)
            self.registry._approved.discard(name)
        self.events.append({"type": "mcp", "text": "MCP disconnected"})
        return {"ok": True, "removed": len(removed)}

    def _backend_failure(self) -> dict:
        """Record a backend failure and return a friendly message.

        Nothing is re-added to the conversation except one assistant error
        turn, so the history stays consistent (one user turn, one reply).
        """
        self.events.append({"type": "error", "text": BACKEND_ERROR_TEXT})
        self.conv.add("assistant", BACKEND_ERROR_TEXT)
        return {"type": "text", "text": BACKEND_ERROR_TEXT}

    def _dispatch_tool_call(self, tool_name: str, args: dict):
        """Shared confirm-first path for structured and text-bridged calls.

        Returns a result dict when the agent loop must stop (confirmation or
        error), or None when the tool already ran and the loop can continue.
        """
        if not tool_name or not isinstance(args, dict):
            return None
        try:
            tool = self.registry.get_tool(tool_name)
        except KeyError:
            error_text = "خطا: ابزار %s وجود ندارد" % tool_name
            self.conv.add("assistant", error_text)
            self.events.append({"type": "error", "text": error_text})
            return {"type": "text", "text": error_text}
        if self.registry.needs_confirm(tool):
            question = self._question_for(tool_name, args)
            confirm_id = "confirm_%d" % self._confirm_seq
            self._confirm_seq += 1
            self.pending[confirm_id] = {
                "tool": tool_name,
                "args": args,
                "question": question,
            }
            self.events.append(
                {"type": "confirm", "id": confirm_id, "tool": tool_name, "question": question}
            )
            return {
                "type": "confirm",
                "id": confirm_id,
                "tool": tool_name,
                "args": args,
                "question": question,
            }
        # Safe tool or unsafe tool in "auto" mode: execute it.
        try:
            tool_result = self.registry.execute(tool_name, args)
        except Exception as exc:
            error_text = "خطا در اجرای ابزار %s: %s" % (tool_name, exc)
            self.conv.add("assistant", error_text)
            self.events.append({"type": "error", "text": error_text})
            return {"type": "text", "text": error_text}
        self.conv.add("user", "Tool '%s' نتیجه: %s" % (tool_name, tool_result))
        self.events.append({"type": "tool", "tool": tool_name, "result": tool_result})
        return None

    def _run(self) -> dict:
        result = None
        for _ in range(self.max_steps):
            # Trim the conversation if it grew beyond the token limit.
            if self.conv.token_estimate() > getattr(_config, "MAX_TOKENS", 32000):
                self.conv.trim()
            if self.backend is None:
                note = "backend خاموش است؛ ابزار قابل اجرا نیست."
                self.conv.add("assistant", note)
                self.events.append({"type": "text", "text": note})
                return {"type": "text", "text": note}
            try:
                resp = self.backend.chat(self.conv.messages())
            except Exception as exc:
                logger.warning("LLM backend chat failed: %s", exc)
                return self._backend_failure()
            if not isinstance(resp, dict):
                logger.warning(
                    "LLM backend returned %s instead of a dict", type(resp).__name__
                )
                return self._backend_failure()
            tool_call = resp.get("tool_call")
            if tool_call:
                tool_name = tool_call.get("name")
                args = tool_call.get("args") or {}
                if not tool_name or not isinstance(args, dict):
                    continue
                outcome = self._dispatch_tool_call(tool_name, args)
                if outcome is not None:
                    return outcome
                continue

            content = resp.get("content")
            if not isinstance(content, str) or not content:
                # No content and no tool call: nothing to report.
                break

            # Text bridge for backends (e.g. OpenCode) that return plain text
            # with tool_call=None. Only known tools are routed; malformed or
            # unknown JSON is ignored and shown as text below.
            bridged = _parse_tool_call_from_text(content)
            if bridged is not None:
                try:
                    self.registry.get_tool(bridged["name"])
                except KeyError:
                    bridged = None  # never execute an unknown tool
                else:
                    outcome = self._dispatch_tool_call(bridged["name"], bridged["args"])
                    if outcome is not None:
                        return outcome
                    continue

            self.conv.add("assistant", content)
            self.events.append({"type": "text", "text": content})
            result = {"type": "text", "text": content}
            break

        if result is None:
            # max_steps exceeded (or empty response): append a note.
            note = "اتصال به ابزار‌ها بیش از حد شد."
            self.conv.add("assistant", note)
            self.events.append({"type": "text", "text": note})
            result = {"type": "text", "text": note}
        return result

    # ------------------------------------------------------------------
    # public API
    # ------------------------------------------------------------------

    @staticmethod
    def _has_keyword(text: str, keywords: list[str]) -> bool:
        """Match keywords safely (word boundaries for latin, token-safe for Persian)."""
        low = text.lower()
        for kw in keywords:
            k = kw.lower().strip()
            if not k:
                continue
            if k.isascii():
                # Word-boundary match to avoid "mic" in "economic", etc.
                if re.search(r"(?<![a-z0-9_])" + re.escape(k) + r"(?![a-z0-9_])", low):
                    return True
            else:
                # Persian/Unicode: require left boundary to avoid matching inside another word.
                left = r"(?<![\w\u0600-\u06FF])"
                if k == "صدا":
                    # Allow common inflections (صدای/صدام/...) but reject unrelated words like "صداقت".
                    if re.search(left + r"صدا(?:ی|یم|یت|یش|ش|مون|تون|شون|ها|هایی)?(?![\w\u0600-\u06FF])", low):
                        return True
                elif k == "می":
                    # too generic alone; ignore if ever passed
                    continue
                else:
                    # Prefix/whole-word match with left boundary (e.g. میکروفون, بلندگو).
                    if re.search(left + re.escape(k), low):
                        return True
        return False

    def handle_message(self, text: str) -> dict:
        if not isinstance(text, str):
            text = str(text)
        # quick local intents (reliable on small 7B)
        low = text.lower()
        audio_keywords = ["صدا", "میکروف", "mic", "sound", "audio", "بلندگو", "هدفون", "اسپیکر", "speaker", "headphone"]
        audio_actions = ["چک", "بررسی", "تست", "test", "check", "قطع", "وصل", "کار نمی", "مشکل", "خراب", "نمیاد", "نیاد", "پخش", "mute", "unmute", "بی صدا", "باصدا"]
        has_audio_kw = self._has_keyword(low, audio_keywords)
        has_audio_action = self._has_keyword(low, audio_actions)
        # Require an explicit audio context to avoid hijacking normal greetings.
        audio_intent = has_audio_kw and has_audio_action
        if audio_intent:
            try:
                result = self.registry.execute("audio_status", {})
                summary = []
                for k, v in (result or {}).items():
                    vv = str(v).strip().splitlines()
                    summary.append(f"{k}: {vv[0] if vv else '-'}")
                msg = "بررسی صدا انجام شد.\n" + "\n".join(summary[:6])
                # Record history only after the tool and formatting succeeded,
                # so a failure cannot leave a duplicate user turn behind.
                self.conv.add("user", text)
                self.events.append({"type": "tool", "name": "audio_status", "result": result})
                self.conv.add("assistant", msg)
                self.events.append({"type": "text", "text": msg})
                return {"type": "text", "text": msg}
            except Exception:
                pass
        if any(k in low for k in ["وضعیت سیستم", "health", "سلامت سیستم", "بررسی سیستم"]):
            try:
                result = self.registry.execute("health", {})
                hw = self.registry.execute("gpu_status", {})
                ram = self.registry.execute("ram_status", {})
                msg = f"وضعیت سیستم: ollama={result.get('ollama')} litellm={result.get('litellm')} | GPU={hw.get('gpus',[{}])[0].get('name','-') if hw.get('gpus') else '-'} | RAM free={ram.get('ram_available',0)//1024//1024}MB"
                self.conv.add("user", text); self.conv.add("assistant", msg); self.events.append({"type":"text","text":msg})
                return {"type":"text","text":msg}
            except Exception:
                pass
        if any(k in low for k in ["ساعت", "time", "زمان"]):
            try:
                result = self.registry.execute("time_now", {})
                msg = f"ساعت الان: {result.get('iso','-')}"
                self.conv.add("user", text); self.conv.add("assistant", msg); self.events.append({"type":"text","text":msg})
                return {"type":"text","text":msg}
            except Exception:
                pass
        self.conv.add("user", text)
        return self._run()

    def confirm(self, confirm_id: str, yes: bool) -> dict:
        entry = self.pending.pop(confirm_id, None)
        if entry is None:
            return {"type": "error"}
        if not yes:
            self.conv.add("user", "کاربر اجرا را لغو کرد")
            return {"type": "deny"}
        tool_name = entry["tool"]
        args = entry["args"]
        try:
            tool = self.registry.get_tool(tool_name)
        except KeyError:
            return {"type": "error"}
        # Explicit yes: remember the approval so CONFIRM_MODE="first" does not
        # ask again for this tool in this process. A deny returned above and
        # therefore never records anything.
        self.registry.record_approval(tool_name)
        try:
            tool_result = self.registry.execute(tool_name, args)
        except Exception as exc:
            error_text = "خطا در اجرای ابزار %s: %s" % (tool_name, exc)
            self.conv.add("assistant", error_text)
            return {"type": "text", "text": error_text}
        self.conv.add("user", "Tool '%s' نتیجه: %s" % (tool_name, tool_result))
        self.events.append({"type": "tool", "tool": tool_name, "result": tool_result})
        # Continue the agent loop after the confirmed tool ran.
        return self._run()
