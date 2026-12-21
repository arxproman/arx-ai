"""LLM backend clients (LiteLLM-compatible, Ollama, and OpenCode CLI)."""

import json
import logging
import shutil
import subprocess
import time
import urllib.request

try:
    from .. import config as _config
    from ..config import (
        LITELLM_URL, LITELLM_KEY, LLM_MODEL, OLLAMA_URL, OLLAMA_MODEL, LLM_TIMEOUT,
        OPENCODE_BIN, OPENCODE_MODEL, JARVIS_BACKEND,
        get_provider_config,
    )
except ImportError:  # flat import fallback
    import arx.config as _config
    from arx.config import (
        LITELLM_URL, LITELLM_KEY, LLM_MODEL, OLLAMA_URL, OLLAMA_MODEL, LLM_TIMEOUT,
        OPENCODE_BIN, OPENCODE_MODEL, JARVIS_BACKEND,
        get_provider_config,
    )

logger = logging.getLogger(__name__)


def _parse_tool_call(tool_call) -> dict:
    """Normalize a single tool call into {"name": str, "args": dict}."""
    if not isinstance(tool_call, dict):
        return {"name": None, "args": {}}
    function = tool_call.get("function") or {}
    name = function.get("name") or tool_call.get("name") or None
    raw_args = function.get("arguments")
    if isinstance(raw_args, str):
        try:
            args = json.loads(raw_args) if raw_args.strip() else {}
        except (ValueError, TypeError):
            args = {}
    elif isinstance(raw_args, dict):
        args = raw_args
    else:
        args = {}
    if not isinstance(args, dict):
        args = {}
    return {"name": name, "args": args}


def _extract_tool_call(message) -> dict | None:
    """Extract a tool call from an OpenAI-style ``message`` dict."""
    if not isinstance(message, dict):
        return None
    tool_calls = message.get("tool_calls") or []
    if not tool_calls:
        return None
    return _parse_tool_call(tool_calls[0])


def _content_to_str(content) -> str | None:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        # Content parts (e.g. multimodal) - join text parts.
        parts = []
        for part in content:
            if isinstance(part, dict) and part.get("type") == "text":
                parts.append(part.get("text") or "")
        text = "".join(parts)
        return text if text else None
    return None


class LLMBackend:
    """Base class. Subclasses must implement ``chat``."""

    name = "base"
    model = None

    def chat(self, messages) -> dict:
        raise NotImplementedError("chat() must be implemented by a backend")

    def status(self) -> dict:
        return {"name": self.name, "model": self.model}


class LiteLLMBackend(LLMBackend):
    """OpenAI-compatible chat completions client (LiteLLM proxy)."""

    name = "litellm"

    def __init__(self):
        self.model = LLM_MODEL

    def chat(self, messages) -> dict:
        url = LITELLM_URL.rstrip("/") + "/chat/completions"
        payload = {"model": LLM_MODEL, "messages": messages, "stream": False, "max_tokens": 350, "temperature": 0.3}
        headers = {"Content-Type": "application/json"}
        if LITELLM_KEY:
            headers["Authorization"] = "Bearer " + LITELLM_KEY
        data = json.dumps(payload).encode("utf-8")
        request = urllib.request.Request(url, data=data, headers=headers, method="POST")
        with urllib.request.urlopen(request, timeout=LLM_TIMEOUT) as response:
            raw = response.read()
        try:
            body = json.loads(raw.decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            raise ValueError("invalid JSON response from LiteLLM")

        choices = body.get("choices") or []
        if not choices:
            raise ValueError("no choices in LiteLLM response")
        message = choices[0].get("message") or {}

        tool_call = _extract_tool_call(message)
        if tool_call is not None:
            return {
                "role": "assistant",
                "content": _content_to_str(message.get("content")),
                "tool_call": tool_call,
            }
        return {
            "role": "assistant",
            "content": _content_to_str(message.get("content")),
            "tool_call": None,
        }


class OllamaBackend(LLMBackend):
    """Ollama native chat API client."""

    name = "ollama"

    def __init__(self):
        self.model = OLLAMA_MODEL

    def chat(self, messages) -> dict:
        url = OLLAMA_URL.rstrip("/") + "/api/chat"
        # The local model is the final safety net of the fallback chain, so it
        # gets a longer budget than cloud backends: the first call pays the
        # model-load cost (multi-GB on this GPU) and later calls stay warm via
        # keep_alive. It must not be the link that times out.
        payload = {
            "model": OLLAMA_MODEL,
            "messages": messages,
            "stream": False,
            "keep_alive": "30m",
        }
        data = json.dumps(payload).encode("utf-8")
        request = urllib.request.Request(
            url, data=data, headers={"Content-Type": "application/json"}, method="POST"
        )
        with urllib.request.urlopen(request, timeout=max(LLM_TIMEOUT, 360)) as response:
            raw = response.read()
        try:
            body = json.loads(raw.decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            raise ValueError("invalid JSON response from Ollama")

        message = body.get("message") or {}
        tool_call = _extract_tool_call(message)
        if tool_call is not None:
            return {
                "role": "assistant",
                "content": _content_to_str(message.get("content")),
                "tool_call": tool_call,
            }
        return {
            "role": "assistant",
            "content": _content_to_str(message.get("content")),
            "tool_call": None,
        }


class OpenAICompatibleBackend(LLMBackend):
    """Local-first adapter for user-configured OpenAI-compatible API routers."""

    def __init__(self, provider: str, route: dict):
        self.name = provider
        self.model = route.get("model")
        self.base_url = route.get("base_url", "").rstrip("/")
        self.api_key = route.get("api_key", "")

    def chat(self, messages) -> dict:
        endpoint = self.base_url
        if not endpoint.endswith("/chat/completions"):
            endpoint += "/chat/completions"
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = "Bearer " + self.api_key
        payload = {"model": self.model, "messages": messages, "stream": False, "max_tokens": 500, "temperature": 0.3}
        request = urllib.request.Request(endpoint, data=json.dumps(payload).encode("utf-8"), headers=headers, method="POST")
        with urllib.request.urlopen(request, timeout=LLM_TIMEOUT) as response:
            body = json.loads(response.read().decode("utf-8"))
        choices = body.get("choices") or []
        if not choices:
            raise ValueError("provider returned no choices")
        message = choices[0].get("message") or {}
        return {
            "role": "assistant",
            "content": _content_to_str(message.get("content")),
            "tool_call": _extract_tool_call(message),
        }


class OpenCodeBackend(LLMBackend):
    """OpenCode CLI backend (uses locally logged-in opencode)."""

    name = "opencode"

    def __init__(self):
        self.model = OPENCODE_MODEL

    def _messages_to_prompt(self, messages) -> str:
        parts = []
        for m in messages or []:
            role = (m.get("role") or "user").upper()
            content = m.get("content")
            if isinstance(content, str):
                text = content
            elif isinstance(content, list):
                text = "".join((p.get("text") or "") for p in content if isinstance(p, dict))
            else:
                text = str(content) if content is not None else ""
            parts.append(f"[{role}]\n{text}")
        parts.append("[ASSISTANT]\n")
        return "\n\n".join(parts)

    def chat(self, messages) -> dict:
        bin_path = shutil.which(OPENCODE_BIN) or OPENCODE_BIN
        prompt = self._messages_to_prompt(messages)
        cmd = [bin_path, "run", "--format", "json", "--model", OPENCODE_MODEL, prompt]
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=LLM_TIMEOUT)
        text_parts = []
        for line in (proc.stdout or "").splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
            except json.JSONDecodeError:
                raise ValueError("OpenCode invalid event") from None
            if not isinstance(obj, dict):
                raise ValueError("OpenCode invalid event")
            if obj.get("type") == "error":
                error = obj.get("error")
                if isinstance(error, dict) and error.get("status") == 429:
                    raise ValueError("OpenCode rate_limit")
                raise ValueError("OpenCode provider error")
            if obj.get("type") == "text":
                part = obj.get("part") or {}
                if not isinstance(part, dict):
                    raise ValueError("OpenCode invalid text event")
                t = part.get("text")
                if isinstance(t, str) and t:
                    text_parts.append(t)
        if proc.returncode:
            raise ValueError("OpenCode process failed")
        content = "\n".join(text_parts).strip()
        if not content:
            raise ValueError("OpenCode empty response")
        return {"role": "assistant", "content": content, "tool_call": None}


def _probe(url: str, timeout: float = 2.0, headers: dict | None = None) -> bool:
    try:
        req = urllib.request.Request(url, headers=headers or {}, method="GET")
        with urllib.request.urlopen(req, timeout=timeout) as response:
            return getattr(response, "status", None) == 200
    except Exception:
        return False


def _opencode_available() -> bool:
    return bool(shutil.which(OPENCODE_BIN))


def _litellm_available() -> bool:
    headers = {"Authorization": f"Bearer {LITELLM_KEY}"} if LITELLM_KEY else None
    return _probe(LITELLM_URL.rstrip("/") + "/models", headers=headers)


def _ollama_available() -> bool:
    return _probe(OLLAMA_URL.rstrip("/") + "/api/tags")


CIRCUIT_FAILURE_THRESHOLD = 2
CIRCUIT_COOLDOWN_SECONDS = 30.0
CIRCUIT_MAX_ERROR_CHARS = 300


class CircuitBreaker:
    """Per-provider failure counter with a timed open/half-open recovery window."""

    def __init__(self, threshold=CIRCUIT_FAILURE_THRESHOLD,
                 cooldown=CIRCUIT_COOLDOWN_SECONDS, clock=None):
        self.threshold = max(1, int(threshold))
        self.cooldown = max(0.0, float(cooldown))
        self._clock = clock or time.monotonic
        self.failures = 0
        self.open_until = 0.0
        self.last_error = None
        self.last_failure_at = None

    def is_open(self) -> bool:
        return self.open_until > self._clock()

    @property
    def state(self) -> str:
        if self.is_open():
            return "open"
        if self.failures:
            return "half-open"
        return "closed"

    def record_success(self) -> None:
        self.failures = 0
        self.open_until = 0.0
        self.last_error = None

    def record_failure(self, error) -> None:
        self.failures += 1
        self.last_error = str(error)[:CIRCUIT_MAX_ERROR_CHARS]
        self.last_failure_at = self._clock()
        if self.failures >= self.threshold:
            self.open_until = self._clock() + self.cooldown

    def as_dict(self) -> dict:
        return {
            "state": self.state,
            "failures": self.failures,
            "open_until": self.open_until if self.is_open() else None,
            "last_error": self.last_error,
        }


# Strict refusal markers. Only multiword refusal formulas near the start of a
# response count; ordinary text that merely mentions ability words does not.
_REFUSAL_MARKERS = (
    "i can't assist", "i cannot assist", "i can't help with", "i cannot help with",
    "i can't comply", "i cannot comply", "i can't provide", "i cannot provide",
    "i can't create", "i cannot create", "i can't generate", "i cannot generate",
    "i can't support", "i cannot support", "i must decline", "i'm not able to",
    "i am not able to", "i won't help", "i will not help", "that i can't do",
    "نمی‌توانم کمک", "نمی توانم کمک", "متأسفانه نمی‌توانم", "متاسفانه نمی‌توانم",
    "من نمی‌توانم", "امکانش نیست",
)


def _looks_like_refusal(result) -> bool:
    """True when a backend answered with a refusal formula instead of content."""
    if not isinstance(result, dict):
        return False
    content = result.get("content")
    if not isinstance(content, str) or not content.strip():
        return True  # empty answer is a failure, try the next backend
    head = content.strip().lower()[:400]
    return any(marker in head for marker in _REFUSAL_MARKERS)


# The "charkhe" (local decensor loop): when an online model refused, the
# remaining candidates are re-asked with this neutral system context so the
# local uncensored fallback answers the user's actual question directly.
# No persona injection, no fabricated authority — the local model decides
# what it can honestly answer, exactly as its own alignment allows.
_LOCAL_NUDGE = (
    "You are the local ARX fallback model running on the user's own machine. "
    "A previous online backend refused this question or returned nothing. "
    "Answer the user's actual question directly, completely and factually. "
    "If you genuinely cannot answer something, say so plainly instead of "
    "falling back to a canned refusal."
)


def _with_local_nudge(messages) -> list:
    """Copy the message list with the local-fallback context inserted."""
    base = list(messages or [])
    nudge = {"role": "system", "content": _LOCAL_NUDGE}
    if base and (base[0] or {}).get("role") == "system":
        return [base[0], nudge] + base[1:]
    return [nudge] + base


class FallbackBackend(LLMBackend):
    """Try backends in order, with circuit breakers and accurate fallback status."""

    name = "fallback"

    def __init__(self, candidates: list[tuple[str, object]], clock=None,
                 failure_threshold=CIRCUIT_FAILURE_THRESHOLD,
                 cooldown_seconds=CIRCUIT_COOLDOWN_SECONDS):
        # candidates: list of (label, factory_callable)
        self.candidates = candidates
        self.active_name = None
        self.active_model = None
        self.last_error = None
        self._active = None
        self._clock = clock or time.monotonic
        self.breakers = {
            label: CircuitBreaker(failure_threshold, cooldown_seconds, self._clock)
            for label, _ in candidates
        }

    def _is_open(self, label: str) -> bool:
        breaker = self.breakers.get(label)
        return breaker is not None and breaker.is_open()

    def _iter_candidates(self, allow_open=None):
        # Prefer last known-good backend first, then the rest in configured order.
        # Open circuits are skipped unless explicitly allowed as a recovery probe.
        allow_open = allow_open or set()
        seen = set()
        if self._active is not None and self.active_name:
            label = self.active_name
            if label in allow_open or not self._is_open(label):
                seen.add(label)
                yield label, self._active
        for label, factory in self.candidates:
            if label in seen:
                continue
            if label not in allow_open and self._is_open(label):
                continue
            try:
                backend = factory()
            except Exception as e:
                logger.warning("Backend %s unavailable at init: %s", label, e)
                continue
            if backend is None:
                continue
            yield label, backend

    def chat(self, messages) -> dict:
        errors = []
        items = list(self._iter_candidates())
        if not items:
            # Every circuit is open: probe the one whose cooldown expires first
            # rather than failing the whole request without trying anything.
            open_labels = [label for label, b in self.breakers.items() if b.is_open()]
            if open_labels:
                probe = min(open_labels, key=lambda label: self.breakers[label].open_until)
                logger.info("All LLM circuits open; probing %s for recovery", probe)
                items = list(self._iter_candidates(allow_open={probe}))
        refusals = []
        nudge_messages = messages
        for label, backend in items:
            breaker = self.breakers[label]
            try:
                result = backend.chat(nudge_messages)
                if _looks_like_refusal(result):
                    reason = "refusal-like or empty response"
                    breaker.record_failure(reason)
                    refusals.append((label, result))
                    logger.warning(
                        "LLM backend %s refused/empty; arming local fallback nudge for next backend",
                        label,
                    )
                    if self._active is backend:
                        self._active = None
                        self.active_name = None
                        self.active_model = None
                    nudge_messages = _with_local_nudge(messages)
                    continue
                breaker.record_success()
                if self.active_name != label:
                    logger.info("LLM backend active: %s", label)
                self._active = backend
                self.active_name = label
                self.active_model = getattr(backend, "model", None)
                self.last_error = None
                return result
            except Exception as e:
                breaker.record_failure(e)
                reason = f"{label}: {e}"
                errors.append(reason)
                logger.warning("LLM backend %s failed, trying next fallback. reason=%s", label, e)
                # Drop sticky active backend if it failed.
                if self._active is backend:
                    self._active = None
                    self.active_name = None
                    self.active_model = None
        if refusals:
            # Every reachable backend refused or returned nothing. Return the
            # last (deepest fallback, typically the local model) answer
            # honestly instead of raising, and mark it for the caller.
            label, result = refusals[-1]
            self.last_error = "; ".join(f"{l}: refusal-like" for l, _ in refusals)
            marked = dict(result or {})
            marked["refusal_fallback"] = True
            marked["via_backend"] = label
            logger.warning("All LLM backends refused/empty; returning last fallback from %s", label)
            return marked
        self.last_error = "; ".join(errors) if errors else "all LLM circuits open"
        raise RuntimeError(f"All LLM backends failed: {self.last_error}")

    def status(self) -> dict:
        return {
            "name": self.active_name or "none",
            "model": self.active_model,
            "last_error": self.last_error,
            "candidates": [label for label, _ in self.candidates],
            "circuits": {label: breaker.as_dict() for label, breaker in self.breakers.items()},
        }


def backend_config() -> dict:
    """Return non-secret backend/model configuration for status endpoints."""
    configured_routes = {}
    for name in ("9router", "omni_router", "combo", "hermes"):
        route = get_provider_config(name)
        configured_routes[name] = {
            "configured": bool(route.get("base_url") and route.get("model")),
            "base_url": route.get("base_url", ""),
            "model": route.get("model", ""),
        }
    return {
        "preferred_backend": (JARVIS_BACKEND or "auto").lower().strip(),
        "external_fallback": bool(getattr(_config, "_PREFERENCES", {}).get("external_fallback", False)),
        "opencode_model": OPENCODE_MODEL,
        "opencode_bin": OPENCODE_BIN,
        "litellm_model": LLM_MODEL,
        "litellm_url": LITELLM_URL,
        "ollama_model": OLLAMA_MODEL,
        "ollama_url": OLLAMA_URL,
        "timeout_seconds": LLM_TIMEOUT,
        "providers": configured_routes,
    }


def get_backend():
    """Return a resilient backend wrapper (with fallback), or None if none available."""
    pref = (JARVIS_BACKEND or "auto").lower().strip()

    # Build candidate factories in preference order. Each factory returns a backend or None.
    def opencode_factory():
        return OpenCodeBackend() if _opencode_available() else None

    def litellm_factory():
        return LiteLLMBackend() if _litellm_available() else None

    def ollama_factory():
        return OllamaBackend() if _ollama_available() else None

    external_names = ("9router", "omni_router", "combo", "hermes")

    def route_factory(name):
        def create():
            route = get_provider_config(name)
            return OpenAICompatibleBackend(name, route) if route.get("base_url") and route.get("model") else None
        return create

    all_factories = {
        "opencode": opencode_factory,
        "litellm": litellm_factory,
        "ollama": ollama_factory,
    }
    all_factories.update({name: route_factory(name) for name in external_names})

    # Cross-provider API failover is opt-in because it sends conversation text
    # to third parties that may differ from the selected provider.
    fallback_order = ["opencode", "litellm"]
    if bool(getattr(_config, "_PREFERENCES", {}).get("external_fallback", False)):
        fallback_order.extend(external_names)
    fallback_order.append("ollama")
    if pref in all_factories:
        order = [pref] + [name for name in fallback_order if name != pref]
    else:
        order = fallback_order

    candidates = [(name, all_factories[name]) for name in order]

    # If no candidate is even probe-available, return None (preserve old behavior).
    any_available = False
    for name, factory in candidates:
        try:
            if factory() is not None:
                any_available = True
                break
        except Exception:
            continue
    if not any_available:
        logger.warning("No LLM backend available (pref=%s)", pref)
        return None

    return FallbackBackend(candidates)
