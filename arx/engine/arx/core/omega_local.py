"""One isolated, tool-free Omega turn against the loopback Ollama server."""
import json
import os
import shutil
import subprocess
import tempfile
import threading
from pathlib import Path

from .security_profile import guardrails_for

_slot = threading.BoundedSemaphore(1)
MODEL = "qwen25-05b:latest"


def ask(message):
    if (not isinstance(message, str) or not 1 <= len(message.strip()) <= 2000
            or message.strip().startswith("-") or "\0" in message):
        return {"error": "پیام نامعتبر است."}
    cli = shutil.which("omega")
    if not cli:
        return {"error": "Omega نصب نیست."}
    if not _slot.acquire(blocking=False):
        return {"error": "Omega در حال پاسخ دادن است."}
    try:
        with tempfile.TemporaryDirectory(prefix="arx-omega-") as directory:
            spec = Path(directory) / "agent.json"
            spec.write_text(json.dumps({
                "id": "arx-local", "name": "ARX Local",
                "instructions": "Reply concisely in the user's language. You cannot execute commands or access files.",
                "model": MODEL, "tools": [], "skills": [],
                "sandbox": {"mode": "none"},
                "guardrails": guardrails_for()
            }), encoding="utf-8")
            env = {"HOME":directory, "PATH":os.defpath, "OMEGA_OFFLINE":"1",
                   "OLLAMA_HOST":"http://127.0.0.1:11434", "LANG":"C.UTF-8"}
            result = subprocess.run(
                [cli,"run","--spec",str(spec),"--input",message.strip(),
                 "--backend","ollama","--model",MODEL,"--no-mcp","--no-learned-skills",
                 "--no-route-policy","--events"],
                cwd=directory, env=env, stdin=subprocess.DEVNULL, capture_output=True,
                text=True, timeout=60, check=True)
            for line in reversed(result.stdout.splitlines()):
                if not line.startswith("{"):
                    continue
                event = json.loads(line)
                if event.get("type") == "run.finished":
                    answer = event.get("output")
                    if (event.get("protocol") == "omega-events/v1" and event.get("status") == "completed"
                            and isinstance(answer,str) and answer.strip()):
                        return {"text": answer[:12000], "model": MODEL}
                    break
    except (OSError,ValueError,subprocess.SubprocessError):
        pass
    finally:
        _slot.release()
    return {"error": "پاسخ کامل از Omega و Ollama محلی دریافت نشد."}
