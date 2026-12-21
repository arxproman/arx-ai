"""OpenAI-compatible inference adapter for explicitly configured gateways."""
import asyncio
import json
import urllib.error
import urllib.request
from urllib.parse import urlsplit
from .provider_router import Inference, ProviderFailure


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class Gateway:
    def __init__(self, base_url, model, key="", timeout=30):
        parsed = urlsplit(base_url)
        if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username:
            raise ValueError("Invalid gateway URL")
        self.url = base_url.rstrip("/") + "/chat/completions"
        self.model, self.key, self.timeout = model, key, timeout

    async def complete(self, messages):
        return await asyncio.to_thread(self._request, messages)

    async def measured(self, messages):
        """Require response metadata for calls that need usage accounting."""
        return await asyncio.to_thread(self._request, messages, True)

    async def budgeted(self, messages, *, budget, job, key, max_tokens,
                       prompt_limit, input_price, output_price):
        """Prices are integer microdollars/token. Unknown outcomes retain the hold."""
        if (type(max_tokens) is not int or max_tokens <= 0 or
                type(prompt_limit) is not int or prompt_limit <= 0 or
                any(type(n) is not int or n < 0 for n in (input_price, output_price))):
            raise ProviderFailure("invalid_budget")
        # Caller supplies a conservative prompt bound including chat formatting.
        budget.reserve(job, key, prompt_limit * input_price + max_tokens * output_price)
        answer = await asyncio.to_thread(self._request, messages, True, max_tokens)
        if (answer.model != self.model or answer.prompt_tokens > prompt_limit
                or answer.completion_tokens > max_tokens):
            raise ProviderFailure("unverified_usage")
        budget.settle(key, answer.prompt_tokens * input_price + answer.completion_tokens * output_price)
        return answer

    def _request(self, messages, measured=False, max_tokens=None):
        headers = {"Content-Type": "application/json"}
        if self.key:
            headers["Authorization"] = "Bearer " + self.key
        payload = {"model": self.model, "messages": messages, "stream": False}
        if max_tokens is not None:
            payload["max_tokens"] = max_tokens
        body = json.dumps(payload, allow_nan=False).encode()
        request = urllib.request.Request(self.url, data=body, headers=headers)
        try:
            with urllib.request.build_opener(_NoRedirect()).open(request, timeout=self.timeout) as response:
                data = json.load(response)
            choice = data["choices"][0]
            message = choice["message"]
            if not isinstance(message, dict):
                raise ProviderFailure("invalid_response")
            if message.get("refusal") or choice.get("finish_reason") == "content_filter":
                raise ProviderFailure("content")
            if not measured:
                return message
            model, usage = data["model"], data["usage"]
            counts = usage["prompt_tokens"], usage["completion_tokens"]
            if (not isinstance(model, str) or not model.strip()
                    or any(type(n) is not int or n < 0 for n in counts)):
                raise ProviderFailure("invalid_response")
            return Inference(message, model, *counts)
        except urllib.error.HTTPError as exc:
            kind = "rate_limit" if exc.code == 429 else "transient" if exc.code >= 500 else "auth" if exc.code in (401,403) else "invalid_request"
            raise ProviderFailure(kind) from exc
        except (urllib.error.URLError, TimeoutError) as exc:
            raise ProviderFailure("transient") from exc
        except (KeyError, ValueError, IndexError, TypeError) as exc:
            raise ProviderFailure("invalid_response") from exc
