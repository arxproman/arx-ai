"""Persistent stdio MCP bridge with explicit connection and bounded calls.

This client uses the MCP stdio JSON-RPC framing directly so the bridge does
not add a new Python dependency to ARX. Processes are created only after the
user presses Connect; unsafe tools remain behind ToolRegistry confirmation.
"""

from __future__ import annotations

import json
import os
import queue
import re
import subprocess
import threading
from pathlib import Path
from typing import Any

from .registry import Tool

CONFIG_PATH = Path(os.environ.get("ARX_MCP_CONFIG", str(Path.home() / ".mcp.json")))
PROTOCOL_VERSION = "2024-11-05"
CALL_TIMEOUT = 30
MAX_RESULT_CHARS = 12000
_TOOL_NAME = re.compile(r"[^A-Za-z0-9_-]+")


def _read_config() -> dict:
    try:
        value = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError, TypeError):
        return {}
    servers = value.get("mcpServers", {}) if isinstance(value, dict) else {}
    return servers if isinstance(servers, dict) else {}


def server_status() -> list[dict]:
    """List configured names and transport support, excluding launch details."""
    rows = []
    for name, spec in sorted(_read_config().items()):
        if not isinstance(name, str) or not isinstance(spec, dict):
            continue
        transport = "stdio" if isinstance(spec.get("command"), str) else "http" if spec.get("url") else "نامشخص"
        rows.append({"name": name[:80], "transport": transport, "configured": transport == "stdio"})
    return rows


class _StdioSession:
    def __init__(self, process: subprocess.Popen):
        self.process = process
        self._responses: queue.Queue = queue.Queue()
        self._write_lock = threading.Lock()
        self._id = 0
        self._reader = threading.Thread(target=self._read_stdout, name="arx-mcp-reader", daemon=True)
        self._reader.start()

    def _read_stdout(self):
        try:
            for line in self.process.stdout:
                try:
                    message = json.loads(line)
                except (ValueError, TypeError):
                    # MCP reserves stdout for JSON-RPC; tolerate incidental startup noise.
                    continue
                if isinstance(message, dict) and "id" in message:
                    self._responses.put(message)
        finally:
            self._responses.put(None)

    def request(self, method: str, params: dict | None = None):
        with self._write_lock:
            if self.process.poll() is not None:
                raise RuntimeError("server process exited")
            self._id += 1
            request_id = self._id
            message = {"jsonrpc": "2.0", "id": request_id, "method": method}
            if params is not None:
                message["params"] = params
            self.process.stdin.write(json.dumps(message, ensure_ascii=False) + "\n")
            self.process.stdin.flush()
            while True:
                try:
                    response = self._responses.get(timeout=CALL_TIMEOUT)
                except queue.Empty as exc:
                    raise TimeoutError("MCP server response timed out") from exc
                if response is None:
                    raise RuntimeError("MCP server closed its output")
                if response.get("id") != request_id:
                    continue
                if "error" in response:
                    raise RuntimeError("MCP request failed")
                return response.get("result", {})

    def notify(self, method: str, params: dict | None = None):
        message = {"jsonrpc": "2.0", "method": method}
        if params is not None:
            message["params"] = params
        with self._write_lock:
            self.process.stdin.write(json.dumps(message, ensure_ascii=False) + "\n")
            self.process.stdin.flush()

    def close(self):
        if self.process.poll() is None:
            self.process.terminate()
            try:
                self.process.wait(timeout=2)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait(timeout=2)


class MCPBridge:
    def __init__(self):
        self._lock = threading.RLock()
        self._sessions: dict[str, _StdioSession] = {}
        self._definitions: dict[str, dict] = {}
        self._errors: dict[str, str] = {}

    @staticmethod
    def _spawn(name: str, spec: dict) -> _StdioSession:
        command = spec.get("command")
        args = spec.get("args", [])
        env = spec.get("env", {})
        cwd = spec.get("cwd")
        if not isinstance(command, str) or not command or len(command) > 500:
            raise ValueError("invalid command")
        if not isinstance(args, list) or len(args) > 100 or not all(isinstance(v, str) and len(v) <= 2000 for v in args):
            raise ValueError("invalid args")
        if not isinstance(env, dict) or len(env) > 200 or not all(isinstance(k, str) and isinstance(v, str) for k, v in env.items()):
            raise ValueError("invalid environment")
        if cwd is not None and not isinstance(cwd, str):
            raise ValueError("invalid working directory")
        process = subprocess.Popen(
            [command, *args], cwd=cwd or None, env={**os.environ, **env}, shell=False,
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            text=True, encoding="utf-8", bufsize=1,
        )
        session = _StdioSession(process)
        try:
            session.request("initialize", {
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": {},
                "clientInfo": {"name": "ARX AI", "version": "0.1"},
            })
            session.notify("notifications/initialized")
            return session
        except Exception:
            session.close()
            raise

    def connect(self, names: list[str] | None = None):
        if names is not None and (not isinstance(names, list) or len(names) > 30 or not all(isinstance(x, str) for x in names)):
            raise ValueError("invalid server selection")
        selected = set(names) if names is not None else None
        configured = _read_config()
        results = []
        with self._lock:
            for name, spec in sorted(configured.items()):
                if not isinstance(name, str) or (selected is not None and name not in selected):
                    continue
                if not isinstance(spec, dict) or not isinstance(spec.get("command"), str):
                    results.append({"name": str(name)[:80], "transport": "http" if isinstance(spec, dict) and spec.get("url") else "نامشخص",
                                    "configured": False, "connected": False, "tools": 0, "error": "transport not supported"})
                    continue
                if name in self._sessions:
                    results.append({"name": name, "transport": "stdio", "configured": True, "connected": True,
                                    "tools": sum(1 for item in self._definitions.values() if item["server"] == name)})
                    continue
                try:
                    session = self._spawn(name, spec)
                    self._sessions[name] = session
                    listed = session.request("tools/list", {})
                    definitions = listed.get("tools", []) if isinstance(listed, dict) else []
                    count = 0
                    for definition in definitions:
                        if not isinstance(definition, dict) or not isinstance(definition.get("name"), str):
                            continue
                        original = definition["name"]
                        exposed = "mcp__%s__%s" % (_TOOL_NAME.sub("_", name), _TOOL_NAME.sub("_", original))
                        self._definitions[exposed] = {
                            "server": name, "original": original,
                            "description": str(definition.get("description") or "MCP tool")[:600],
                            "schema": definition.get("inputSchema") or {"type": "object", "properties": {}},
                        }
                        count += 1
                    results.append({"name": name, "transport": "stdio", "configured": True,
                                    "connected": True, "tools": count})
                    self._errors.pop(name, None)
                except Exception as exc:
                    session = self._sessions.pop(name, None)
                    if session:
                        session.close()
                    self._errors[name] = type(exc).__name__
                    results.append({"name": name, "transport": "stdio", "configured": True,
                                    "connected": False, "tools": 0, "error": "server unavailable"})
        return results

    def call(self, exposed: str, arguments: dict):
        if not isinstance(arguments, dict):
            raise ValueError("tool arguments must be an object")
        with self._lock:
            definition = self._definitions.get(exposed)
            if not definition:
                raise KeyError(exposed)
            session = self._sessions.get(definition["server"])
            if not session:
                raise RuntimeError("MCP server is disconnected")
            result = session.request("tools/call", {"name": definition["original"], "arguments": arguments})
        content = result.get("content", []) if isinstance(result, dict) else []
        return {
            "is_error": bool(result.get("isError")) if isinstance(result, dict) else False,
            "content": [str(item.get("text", ""))[:MAX_RESULT_CHARS] for item in content
                        if isinstance(item, dict) and item.get("type") == "text"],
        }

    def list_tools(self):
        with self._lock:
            adapters = []
            for exposed, definition in self._definitions.items():
                adapters.append(Tool(
                    name=exposed,
                    description="MCP/%s: %s" % (definition["server"], definition["description"]),
                    parameters=definition["schema"] if isinstance(definition["schema"], dict) else {"type": "object", "properties": {}},
                    safe=False,
                    run=lambda arguments, name=exposed: self.call(name, arguments),
                ))
            return adapters

    def status(self):
        with self._lock:
            return [{**row, "connected": row["name"] in self._sessions,
                     "tools": sum(1 for definition in self._definitions.values() if definition["server"] == row["name"]),
                     **({"error": self._errors[row["name"]]} if row["name"] in self._errors else {})}
                    for row in server_status()]

    def disconnect(self):
        with self._lock:
            sessions = list(self._sessions.values())
            self._sessions.clear()
            self._definitions.clear()
        for session in sessions:
            session.close()


_BRIDGE = None
_BRIDGE_LOCK = threading.Lock()


def get_bridge() -> MCPBridge:
    global _BRIDGE
    with _BRIDGE_LOCK:
        if _BRIDGE is None:
            _BRIDGE = MCPBridge()
        return _BRIDGE
