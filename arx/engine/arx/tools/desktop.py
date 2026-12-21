"""Desktop mouse/keyboard control tools (confirmation-gated).

Wayland (GNOME) reality on this machine:
  - xdotool drives Xwayland windows only (the ARX web UI, Electron/Chrome,
    most app windows launched as X11 apps).
  - ydotool drives the whole Wayland desktop via uinput, but needs the
    uinput permission (root or input group) — set up by
    scripts/arx-sudo-setup.sh.

The engine binds to loopback only; these tools are unsafe (confirm-first)
so a voice/text agent must get an explicit yes before acting.
"""

import os
import shutil
import subprocess
from typing import Any

try:
    from .registry import Tool
except ImportError:  # flat import fallback
    from arx.tools.registry import Tool


def _schema(properties: dict, required: list) -> dict:
    return {"type": "object", "properties": properties, "required": required}


def _display() -> str:
    return os.environ.get("DISPLAY") or ":0"


def _have(binary: str) -> bool:
    return bool(shutil.which(binary))


def backend_status() -> dict:
    return {
        "session_type": os.environ.get("XDG_SESSION_TYPE", "unknown"),
        "display": _display(),
        "xdotool": _have("xdotool"),
        "ydotool": _have("ydotool"),
        "note": (
            "xdotool controls Xwayland windows; ydotool (needs uinput setup, "
            "run scripts/arx-sudo-setup.sh once) controls the full Wayland desktop."
        ),
    }


def _run(cmd: list[str], timeout: float = 8.0) -> dict:
    env = dict(os.environ)
    env.setdefault("DISPLAY", ":0")
    env.setdefault("XAUTHORITY", os.environ.get("XAUTHORITY", ""))
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, env=env)
        return {
            "rc": proc.returncode,
            "stdout": (proc.stdout or "").strip()[:500],
            "stderr": (proc.stderr or "").strip()[:500],
        }
    except FileNotFoundError:
        return {"rc": 127, "stdout": "", "stderr": f"{cmd[0]} not installed"}
    except subprocess.TimeoutExpired:
        return {"rc": 124, "stdout": "", "stderr": "timeout"}


def desktop_input(args: dict) -> dict:
    """Move / click / drag / type / press keys on the desktop.

    action: move|click|double_click|right_click|drag|type_text|key|scroll
    """
    action = str(args.get("action") or "").strip()
    x = args.get("x")
    y = args.get("y")

    use_y = _have("ydotool")
    use_x = _have("xdotool")
    if not use_y and not use_x:
        return {"error": "no input backend installed (xdotool/ydotool); run scripts/arx-sudo-setup.sh"}

    def move(a, b):
        if use_y:
            return _run(["ydotool", "mousemove", "-a", str(int(a)), str(int(b))])
        return _run(["xdotool", "mousemove", str(int(a)), str(int(b))])

    def click(button="1", repeat="1"):
        if use_y:
            flag = {"1": "0x11000", "2": "0x11001", "3": "0x11002"}.get(button, "0x11000")
            return _run(["ydotool", "click", flag])
        return _run(["xdotool", "click", "--repeat", repeat, button])

    if action == "move":
        if x is None or y is None:
            return {"error": "move needs x and y"}
        return move(x, y)
    if action == "click":
        if x is not None and y is not None:
            move(x, y)
        return click("1")
    if action == "double_click":
        if x is not None and y is not None:
            move(x, y)
        return click("1", "2")
    if action == "right_click":
        if x is not None and y is not None:
            move(x, y)
        return click("3")
    if action == "drag":
        if args.get("to_x") is None or args.get("to_y") is None:
            return {"error": "drag needs x,y and to_x,to_y"}
        move(x, y)
        if use_y:
            down = _run(["ydotool", "click", "0x11000"])
        else:
            down = _run(["xdotool", "mousedown", "1"])
        move(args["to_x"], args["to_y"])
        if use_y:
            up = _run(["ydotool", "click", "0x11000"])
        else:
            up = _run(["xdotool", "mouseup", "1"])
        return {"down": down.get("rc"), "up": up.get("rc")}
    if action == "type_text":
        text = args.get("text")
        if not isinstance(text, str) or not text:
            return {"error": "type_text needs text"}
        if use_y:
            return _run(["ydotool", "type", text])
        return _run(["xdotool", "type", "--", text])
    if action == "key":
        combo = args.get("combo")
        if not isinstance(combo, str) or not combo:
            return {"error": "key needs combo (e.g. ctrl+l)"}
        if use_y:
            return _run(["ydotool", "key", combo])
        return _run(["xdotool", "key", combo])
    if action == "scroll":
        dy = int(args.get("dy") or 120)
        if use_y:
            return _run(["ydotool", "mousemove", "-w", "0", str(dy)])
        return _run(["xdotool", "click", "--button", "4" if dy > 0 else "5"])
    return {"error": f"unknown action {action!r}"}


def desktop_windows(_args: dict = None) -> dict:
    """List visible window ids + names (xdotool/Xwayland view)."""
    if not _have("xdotool"):
        return {"error": "xdotool not installed"}
    res = _run(["xdotool", "search", "--onlyvisible", "--name", "."], timeout=10)
    windows = []
    for wid in (res.get("stdout") or "").split():
        name = _run(["xdotool", "getwindowname", wid])
        geom = _run(["xdotool", "getwindowgeometry", "--shell", wid])
        windows.append({"id": wid, "name": name.get("stdout") or "", "geometry": geom.get("stdout", "")[:80]})
        if len(windows) >= 25:
            break
    return {"windows": windows}


def desktop_screenshot(_args: dict = None) -> dict:
    """Full-screen screenshot saved under engine/data/screenshots."""
    out_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "screenshots")
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, f"arx-{int(__import__('time').time())}.png")
    env = dict(os.environ)
    env.setdefault("DISPLAY", ":0")
    xwd = path + ".xwd"
    try:
        subprocess.run(["xwd", "-root", "-out", xwd], check=True, timeout=10, env=env)
        subprocess.run(["ffmpeg", "-y", "-i", xwd, path], check=True, timeout=15,
                       capture_output=True, env=env)
        os.remove(xwd)
        return {"path": path, "bytes": os.path.getsize(path)}
    except Exception as exc:
        return {"error": str(exc)[:160]}


def get_desktop_tools():
    return [
        Tool(
            name="desktop_status",
            description="Report desktop input backends (xdotool/ydotool), session type and display",
            parameters=_schema({}, []),
            safe=True,
            run=lambda _a: backend_status(),
        ),
        Tool(
            name="desktop_windows",
            description="List visible desktop windows with names (Xwayland view)",
            parameters=_schema({}, []),
            safe=True,
            run=desktop_windows,
        ),
        Tool(
            name="desktop_screenshot",
            description="Take a full-screen screenshot and return its saved path",
            parameters=_schema({}, []),
            safe=True,
            run=desktop_screenshot,
        ),
        Tool(
            name="desktop_input",
            description=(
                "Control desktop mouse/keyboard: action=move|click|double_click|right_click|"
                "drag|type_text|key|scroll with x,y / to_x,to_y / text / combo"
            ),
            parameters=_schema(
                {
                    "action": {"type": "string"},
                    "x": {"type": "integer"},
                    "y": {"type": "integer"},
                    "to_x": {"type": "integer"},
                    "to_y": {"type": "integer"},
                    "text": {"type": "string"},
                    "combo": {"type": "string"},
                    "dy": {"type": "integer"},
                },
                ["action"],
            ),
            safe=False,
            run=desktop_input,
        ),
    ]
