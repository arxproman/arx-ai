"""Tool dataclass, registry and confirmation exception."""

from dataclasses import dataclass
from typing import Any, Callable

try:
    from .. import config as _config
except ImportError:  # flat import fallback
    import arx.config as _config


@dataclass
class Tool:
    name: str
    description: str
    parameters: dict
    safe: bool
    run: Callable[[dict], Any]


class ConfirmationRequired(Exception):
    """Raised (conceptually) when an unsafe tool needs confirmation."""

    def __init__(self, tool, args, question):
        self.tool = tool
        self.args = args
        self.question = question
        super().__init__(question)


class ToolRegistry:
    def __init__(self):
        self._tools = {}
        # Session-scoped approval memory used by CONFIRM_MODE="first": tool
        # names the user explicitly approved once in this process. It is
        # intentionally not persisted and starts empty for every registry.
        self._approved = set()

    def register(self, tool: Tool) -> Tool:
        self._tools[tool.name] = tool
        return tool

    def record_approval(self, name: str) -> None:
        """Remember that the user approved ``name`` for the rest of the session.

        Call this only after an explicit ``yes`` (see
        ``Orchestrator.confirm``); a deny must never record an approval.
        """
        self._approved.add(name)

    def is_approved(self, name: str) -> bool:
        """Whether ``name`` was already approved once in this process."""
        return name in self._approved

    def list_tools(self):
        return list(self._tools.values())

    def get_tool(self, name: str):
        if name not in self._tools:
            raise KeyError(name)
        return self._tools[name]

    def execute(self, name: str, args: dict):
        tool = self.get_tool(name)
        return tool.run(args)

    def needs_confirm(self, tool: Tool) -> bool:
        """Whether ``tool`` must be confirmed by the user before it runs.

        Safe tools never need confirmation. For unsafe tools the
        ``JARVIS_CONFIRM`` mode (``_config.CONFIRM_MODE``) decides:

        - ``first`` (default): confirm only the first unsafe call of each
          tool name. After the user explicitly approves it, later calls of
          the SAME tool run without asking again in this process. A deny
          records nothing, so the tool asks again next time.
        - ``always``: confirm every unsafe tool call, even after an earlier
          approval.
        - ``auto``: trusted mode - unsafe tools run without confirmation.
          Only use it when the caller/environment is trusted.

        Any unexpected mode value falls back to confirming (fail safe).
        """
        if tool.safe:
            return False
        mode = getattr(_config, "CONFIRM_MODE", "first")
        if mode == "auto":
            return False
        if mode == "always":
            return True
        if mode == "first":
            return not self.is_approved(tool.name)
        # Unknown mode: never run an unsafe tool silently.
        return True
