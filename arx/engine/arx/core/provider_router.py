"""Route inference before tool dispatch, within an explicit provider allowlist."""
from dataclasses import dataclass
import asyncio


class ProviderFailure(Exception):
    def __init__(self, kind):
        self.kind = kind
        super().__init__(kind)


class NoProviderAvailable(Exception):
    pass


@dataclass(frozen=True)
class Inference:
    message: dict
    model: str
    prompt_tokens: int
    completion_tokens: int


@dataclass
class Provider:
    name: str
    model: str
    capabilities: frozenset
    complete: object


async def complete(providers, messages, *, allowed, required=frozenset(), timeout=30):
    failures = []
    loop = asyncio.get_running_loop()
    deadline = loop.time() + timeout
    for provider in providers:
        if provider.name not in allowed or not required <= provider.capabilities:
            continue
        try:
            remaining = deadline - loop.time()
            if remaining <= 0:
                failures.append((provider.name, "deadline"))
                break
            result = await asyncio.wait_for(provider.complete(messages), remaining)
            reply = {"provider": provider.name, "model": provider.model,
                     "result": result, "fallback_reasons": failures}
            if isinstance(result, Inference):
                reply.update(model=result.model, requested_model=provider.model,
                             result=result.message, usage={"prompt_tokens": result.prompt_tokens,
                                                           "completion_tokens": result.completion_tokens})
            return reply
        except asyncio.TimeoutError:
            failures.append((provider.name, "timeout"))
        except ProviderFailure as exc:
            if exc.kind not in {"rate_limit", "transient"}:
                raise
            failures.append((provider.name, exc.kind))
    raise NoProviderAvailable(failures)
