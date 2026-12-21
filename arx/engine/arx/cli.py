"""ARX command line interface.

Subcommands:
  status  - show hardware status
  tools   - list available tools
  ask "text" [--print] - send a message through the orchestrator
  confirm - list pending confirmations and resolve them
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

# Make the project root importable so ``arx.*`` imports work even when
# this file is executed directly.
_PROJECT_ROOT = Path(__file__).resolve().parents[1]
_PROJECT_ROOT_STR = str(_PROJECT_ROOT)
if _PROJECT_ROOT_STR not in sys.path:
    sys.path.insert(0, _PROJECT_ROOT_STR)


# ----------------------------------------------------------------------
# Helpers for reading pending items (dict or object attributes)
# ----------------------------------------------------------------------
def _get_field(item: Any, field: str, default: Any = None) -> Any:
    if isinstance(item, dict):
        return item.get(field, default)
    return getattr(item, field, default)


def _get_pending(orchestrator: Any) -> Dict[Any, Any]:
    """Return the pending confirmations mapping of an orchestrator."""
    for attr in ("pending", "confirmations", "_pending", "pending_confirmations"):
        value = getattr(orchestrator, attr, None)
        if value is not None:
            return value
    getter = getattr(orchestrator, "get_pending", None)
    if callable(getter):
        try:
            value = getter()
            if value is not None:
                return value
        except Exception:
            pass
    return {}


# ----------------------------------------------------------------------
# TTS helper (guarded: voice may be unavailable)
# ----------------------------------------------------------------------
def _speak(text: str) -> None:
    """Speak text via voice.tts.speak if available."""
    try:
        from arx.voice import tts

        speak = getattr(tts, "speak", None)
        if callable(speak):
            speak(text)
            return
    except Exception:
        pass
    try:
        from arx.voice.tts import speak

        if callable(speak):
            speak(text)
            return
    except Exception:
        pass


# ----------------------------------------------------------------------
# Orchestrator singleton
# ----------------------------------------------------------------------
_orchestrator: Any = None


def _get_orchestrator() -> Any:
    """Create (once) and return the singleton Orchestrator, or None."""
    global _orchestrator
    if _orchestrator is None:
        try:
            from arx.core.orchestrator import Orchestrator
        except Exception as exc:
            print(f"error: cannot import orchestrator: {exc}", file=sys.stderr)
            return None
        try:
            try:
                _orchestrator = Orchestrator()
            except TypeError:
                _orchestrator = Orchestrator(None)
        except Exception as exc:
            print(f"error: cannot create orchestrator: {exc}", file=sys.stderr)
            return None
    return _orchestrator


def _prompt_yes_no(prompt: str = "y/n: ") -> bool:
    while True:
        try:
            answer = input(prompt).strip().lower()
        except EOFError:
            return False
        if answer in ("y", "yes", "true", "1", "ok", "yeah"):
            return True
        if answer in ("n", "no", "false", "0", "nope", "nah"):
            return False
        print("Please answer y or n.")


# ----------------------------------------------------------------------
# Formatting helpers
# ----------------------------------------------------------------------
def _format_hardware(hardware: Dict[str, Any]) -> str:
    lines: List[str] = []
    gpu = hardware.get("gpu")
    if gpu is None:
        lines.append("gpu: unavailable")
    else:
        lines.append(
            "gpu: {name} (total={vram_total} MiB, free={vram_free} MiB, "
            "util={util}%, temp={temp})".format(
                name=gpu.get("name") or "unknown",
                vram_total=gpu.get("vram_total"),
                vram_free=gpu.get("vram_free"),
                util=gpu.get("util"),
                temp=gpu.get("temp"),
            )
        )
    ram_total = hardware.get("ram_total")
    ram_free = hardware.get("ram_free")
    lines.append(f"ram: total={ram_total} MiB, free={ram_free} MiB")
    lines.append(
        f"cpu: count={hardware.get('cpu_count')}, load={hardware.get('load')}"
    )
    disks = hardware.get("disks") or []
    for disk in disks:
        lines.append(
            "disk: {path} total={total} used={used} free={free}".format(
                path=disk.get("path"),
                total=disk.get("total"),
                used=disk.get("used"),
                free=disk.get("free"),
            )
        )
    warnings = hardware.get("warnings") or []
    if warnings:
        lines.append("warnings: " + ", ".join(str(w) for w in warnings))
    return "\n".join(lines)


# ----------------------------------------------------------------------
# Subcommand implementations
# ----------------------------------------------------------------------
def _cmd_status(args: Optional[argparse.Namespace] = None) -> int:
    try:
        from arx.monitor.hardware import get_hardware
    except Exception as exc:
        print(f"error: cannot import hardware module: {exc}", file=sys.stderr)
        return 1
    try:
        hardware = get_hardware()
    except Exception as exc:
        print(f"error: failed to collect hardware info: {exc}", file=sys.stderr)
        return 1
    print(_format_hardware(hardware))
    return 0


def _cmd_tools(args: Optional[argparse.Namespace] = None) -> int:
    try:
        from arx.tools.registry import ToolRegistry
    except Exception as exc:
        print(f"error: cannot import ToolRegistry: {exc}", file=sys.stderr)
        return 1
    try:
        registry = ToolRegistry()
        # Best effort: also register the system tools if available.
        try:
            from arx.tools.system import get_system_tools

            for tool in get_system_tools():
                registry.register(tool)
        except Exception:
            pass
        tools = registry.list_tools()
    except Exception as exc:
        print(f"error: failed to list tools: {exc}", file=sys.stderr)
        return 1
    for tool in tools:
        name = _get_field(tool, "name")
        if name is None:
            continue
        description = _get_field(tool, "description", "")
        safe = bool(_get_field(tool, "safe", False))
        flag = "safe" if safe else "unsafe"
        print(f"{name}: {description} ({flag})")
    return 0


def _handle_reply(result: Any, print_text: bool) -> None:
    """Handle a text/deny result coming from the orchestrator."""
    if not isinstance(result, dict):
        return
    rtype = result.get("type")
    if rtype == "text":
        text = result.get("text", "")
        if print_text:
            print(text)
        else:
            _speak(text)


def _cmd_ask(args: Optional[argparse.Namespace] = None) -> int:
    orchestrator = _get_orchestrator()
    if orchestrator is None:
        return 1
    text = args.text
    try:
        result = orchestrator.handle_message(text)
    except Exception as exc:
        print(f"error: orchestrator failed: {exc}", file=sys.stderr)
        return 1
    if not isinstance(result, dict):
        if getattr(args, "print_text", False):
            print(result)
        return 0

    rtype = result.get("type")
    if rtype == "text":
        # Do not print the text unless --print was given; speak it instead.
        _handle_reply(result, bool(getattr(args, "print_text", False)))
        return 0

    if rtype == "confirm":
        question = result.get("question", "Confirmation required")
        print(question)
        yes = _prompt_yes_no("y/n: ")
        try:
            confirm_result = orchestrator.confirm(result.get("id"), yes)
        except Exception as exc:
            print(f"error: confirm failed: {exc}", file=sys.stderr)
            return 1
        _handle_reply(confirm_result, bool(getattr(args, "print_text", False)))
        return 0

    _handle_reply(result, bool(getattr(args, "print_text", False)))
    return 0


def _cmd_confirm(args: Optional[argparse.Namespace] = None) -> int:
    orchestrator = _get_orchestrator()
    if orchestrator is None:
        return 1
    pending = _get_pending(orchestrator)
    if not pending:
        print("No pending confirmations.")
        return 0
    for confirm_id in list(pending.keys()):
        item = pending[confirm_id]
        question = _get_field(item, "question", default=str(item))
        print(f"Confirmation {confirm_id}: {question}")
        yes = _prompt_yes_no("y/n: ")
        try:
            result = orchestrator.confirm(confirm_id, yes)
        except Exception as exc:
            print(f"error: confirm failed: {exc}", file=sys.stderr)
            continue
        if isinstance(result, dict) and result.get("type") == "text":
            print(result.get("text", ""))
    return 0


# ----------------------------------------------------------------------
# Argument parser
# ----------------------------------------------------------------------
def _cmd_react(args: Optional[argparse.Namespace] = None) -> int:
    """Run a unified engineering/physics/math reactor tool from CLI."""
    try:
        from arx.tools.reactor import run_tool
    except Exception as exc:
        print(f"error: cannot import reactor: {exc}", file=sys.stderr)
        return 1

    # Parse KEY=VALUE args into a dict
    kwargs: Dict[str, Any] = {}
    for item in args.arg or []:
        if "=" not in item:
            print(f"error: --arg '{item}' is not KEY=VALUE", file=sys.stderr)
            return 1
        key, value = item.split("=", 1)
        # Try to convert to numeric types
        try:
            if "." in value:
                value = float(value)
            else:
                value = int(value)
        except ValueError:
            pass
        kwargs[key] = value

    try:
        result = run_tool(args.tool, kwargs)
    except KeyError as exc:
        print(f"error: unknown reactor tool '{args.tool}'", file=sys.stderr)
        return 1
    except Exception as exc:
        print(f"error: reactor tool failed: {exc}", file=sys.stderr)
        return 1

    # Pretty-print the result
    import json as _json
    print(_json.dumps(result, ensure_ascii=False, indent=2))
    return 0


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="arx", description="ARX AI CLI"
    )
    subparsers = parser.add_subparsers(dest="command")
    subparsers.required = True

    p_status = subparsers.add_parser("status", help="show hardware status")
    p_status.set_defaults(func=_cmd_status)

    p_tools = subparsers.add_parser("tools", help="list available tools")
    p_tools.set_defaults(func=_cmd_tools)

    p_ask = subparsers.add_parser("ask", help="send a message to the orchestrator")
    p_ask.add_argument("text", help="message text")
    p_ask.add_argument(
        "--print",
        action="store_true",
        dest="print_text",
        help="print the reply instead of speaking it",
    )
    p_ask.set_defaults(func=_cmd_ask)

    p_confirm = subparsers.add_parser(
        "confirm", help="list pending confirmations and resolve them"
    )
    p_confirm.set_defaults(func=_cmd_confirm)

    p_react = subparsers.add_parser(
        "react",
        help="run a unified engineering/physics/math reactor tool",
    )
    p_react.add_argument(
        "tool", help="reactor tool name (e.g. bohr_energy, particle_in_box, solve_quadratic, prime_factor)"
    )
    p_react.add_argument(
        "--arg",
        action="append",
        default=[],
        help="KEY=VALUE argument for the tool (repeatable)",
    )
    p_react.set_defaults(func=_cmd_react)

    return parser


def main(argv: Optional[List[str]] = None) -> int:
    parser = _build_parser()
    args = parser.parse_args(argv)
    func = getattr(args, "func", None)
    if func is None:
        parser.print_help()
        return 1
    try:
        return func(args) or 0
    except Exception as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
