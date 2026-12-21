"""Conversation context / message history."""

try:
    from .. import config as _config
except ImportError:  # flat import fallback
    import arx.config as _config


def _max_tokens() -> int:
    """Current MAX_TOKENS from the config module."""
    value = getattr(_config, "MAX_TOKENS", None)
    if isinstance(value, int) and value > 0:
        return value
    return 32000


class Conversation:
    """A simple message history with token estimation and trimming."""

    def __init__(self):
        self._messages = []

    def add(self, role: str, content: str) -> None:
        self._messages.append({"role": role, "content": content})

    def messages(self):
        """Return a copy of the current messages."""
        return [dict(m) for m in self._messages]

    def token_estimate(self) -> int:
        """Rough token estimate: sum of len(content)//4 for all messages."""
        total = 0
        for message in self._messages:
            content = message.get("content")
            if isinstance(content, str):
                total += len(content) // 4
        return total

    def trim(self) -> None:
        """Remove oldest non-system messages while over the token limit."""
        limit = _max_tokens()
        while self.token_estimate() > limit:
            index = None
            for i, message in enumerate(self._messages):
                if message.get("role") != "system":
                    index = i
                    break
            if index is None:
                # Only system messages remain and we are still over the
                # limit; nothing safe to remove.
                break
            del self._messages[index]
