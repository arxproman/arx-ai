"""System tools (safe and unsafe) for ARX AI."""

import ipaddress
import os
import shlex
import shutil
import socket
import stat
import subprocess
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

try:
    from ..config import LITELLM_URL, OLLAMA_URL, ROOT, _MASTER_KEY_FILE
    from .registry import Tool
except ImportError:  # flat import fallback
    from arx.config import LITELLM_URL, OLLAMA_URL, ROOT, _MASTER_KEY_FILE
    from arx.tools.registry import Tool


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------

def _ping(url: str, timeout: float = 2.0) -> bool:
    try:
        with urllib.request.urlopen(url, timeout=timeout) as response:
            return getattr(response, "status", None) == 200
    except Exception:
        return False


def _run_nvidia_smi(extra_args):
    """Run nvidia-smi with the given query args; return stdout or None."""
    command = ["nvidia-smi"] + list(extra_args)
    try:
        proc = subprocess.run(
            command,
            capture_output=True,
            text=True,
            timeout=10,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    if proc.returncode != 0:
        return None
    return proc.stdout.strip()


def _schema(properties: dict, required: list) -> dict:
    return {"type": "object", "properties": properties, "required": required}


# ---------------------------------------------------------------------------
# security guards
# ---------------------------------------------------------------------------

_MAX_READ_BYTES = 200 * 1024
_MAX_REDIRECTS = 3
_SENSITIVE_PATH_OVERRIDE = "JARVIS_ALLOW_SENSITIVE_PATHS"
_LOCAL_FETCH_OVERRIDE = "JARVIS_ALLOW_LOCAL_FETCH"


def _override_enabled(name: str) -> bool:
    """True when the user deliberately set an escape-hatch env var."""
    return os.environ.get(name, "").strip().lower() in ("1", "true", "yes", "on")


def _is_sensitive_name(name: str) -> bool:
    """Whether a file name looks like a secret or credential file."""
    lowered = name.lower()
    if lowered == ".env.example":
        # Documentation template; it must never hold real values.
        return False
    if lowered.startswith(".env") or lowered.endswith(".env"):
        return True
    if lowered.endswith((".pem", ".key", ".p12", ".pfx", ".jks", ".keystore")):
        return True
    if lowered.startswith(("id_rsa", "id_dsa", "id_ecdsa", "id_ed25519")):
        return True
    return lowered in {
        "authorized_keys",
        "credentials",
        "credentials.json",
        ".netrc",
        "_netrc",
        ".pgpass",
        ".git-credentials",
        ".htpasswd",
        ".npmrc",
        ".pypirc",
        "master_key",
        ".master_key",
    }


def _is_sensitive_dir(path: Path) -> bool:
    """Whether ``path`` is, or lives under, a known credential directory."""
    home = Path.home()
    for blocked in (home / ".ssh", home / ".aws", home / ".gnupg"):
        if path == blocked or blocked in path.parents:
            return True
    # ~/.config/claude* (claude-ollama holds the LiteLLM master key file).
    config_dir = home / ".config"
    for candidate in (path, *path.parents):
        if candidate.parent == config_dir and candidate.name.lower().startswith("claude"):
            return True
    return False


_SENSITIVE_SCAN_LIMIT = 500


def _iter_regular_files(root: Path, limit: int = _SENSITIVE_SCAN_LIMIT):
    """Yield at most ``limit`` file paths under ``root`` (file or directory)."""
    try:
        if root.is_file():
            yield root
            return
        if not root.is_dir():
            return
    except OSError:
        return
    seen = 0
    for dirpath, _dirnames, filenames in os.walk(root, onerror=lambda exc: None):
        for name in filenames:
            yield Path(dirpath) / name
            seen += 1
            if seen >= limit:
                return


def _sensitive_inodes() -> set:
    """``(st_dev, st_ino)`` of the files protected by the path denylist.

    A hardlink to a sensitive file has an ordinary-looking path, so the
    inode is the only reliable identity. Computed once per guarded call.
    """
    home = Path.home()
    roots = [
        home / ".ssh",
        ROOT / ".env",
        _MASTER_KEY_FILE,
        home / ".aws" / "credentials",
    ]
    config_dir = home / ".config"
    try:
        roots.extend(
            entry
            for entry in config_dir.iterdir()
            if entry.name.lower().startswith("claude") and entry.is_dir()
        )
    except OSError:
        pass
    inodes = set()
    for root in roots:
        for path in _iter_regular_files(root):
            try:
                info = os.stat(path)
            except OSError:
                continue
            if stat.S_ISREG(info.st_mode):
                inodes.add((info.st_dev, info.st_ino))
    return inodes


def _denied_path_message(path: Path) -> str:
    return (
        "دسترسی به مسیر حساس مسدود شد: %s — برای اجازهٔ صریح "
        "%s=1 را تنظیم کنید." % (path, _SENSITIVE_PATH_OVERRIDE)
    )


def _guard_path(raw_path: Any):
    """Resolve ``raw_path`` and reject sensitive locations by default.

    Returns ``(resolved_path, None)`` when allowed or ``(None, error)``
    with a Persian error message when denied.
    """
    if not isinstance(raw_path, str) or not raw_path.strip():
        return None, "مسیر فایل نامعتبر است"
    try:
        resolved = Path(raw_path).expanduser().resolve()
    except (OSError, RuntimeError, ValueError) as exc:
        return None, "مسیر نامعتبر است: %s" % exc
    if _override_enabled(_SENSITIVE_PATH_OVERRIDE):
        return resolved, None
    # /proc and /sys expose process environment and kernel state.
    for pseudo in (Path("/proc"), Path("/sys")):
        if resolved == pseudo or pseudo in resolved.parents:
            return None, _denied_path_message(resolved)
    if _is_sensitive_dir(resolved) or _is_sensitive_name(resolved.name):
        return None, _denied_path_message(resolved)
    # Hardlink check: a second name for a sensitive file looks innocent, so
    # compare device/inode. Directories (e.g. list_files targets) stop at the
    # stat below; the inode set is only built for multiply-linked files.
    try:
        info = os.stat(resolved)
    except OSError:
        return resolved, None
    if not stat.S_ISREG(info.st_mode) or info.st_nlink < 2:
        return resolved, None
    if (info.st_dev, info.st_ino) in _sensitive_inodes():
        return None, _denied_path_message(resolved)
    return resolved, None


def _ip_is_blocked(ip_text: str) -> bool:
    """True for loopback/private/link-local/metadata/unspecified addresses."""
    try:
        ip = ipaddress.ip_address(ip_text.split("%", 1)[0])
    except ValueError:
        return True
    candidates = [ip]
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        candidates.append(ip.ipv4_mapped)
    for addr in candidates:
        if (
            addr.is_loopback
            or addr.is_private
            or addr.is_link_local
            or addr.is_unspecified
            or addr.is_multicast
            or addr.is_reserved
            or not addr.is_global
        ):
            return True
    return False


def _check_fetch_url(url: str):
    """Return None when ``url`` may be fetched, else a Persian error."""
    if not isinstance(url, str) or not url.strip():
        return "آدرس نامعتبر است"
    try:
        parts = urllib.parse.urlsplit(url)
    except ValueError as exc:
        return "آدرس نامعتبر است: %s" % exc
    if parts.scheme.lower() not in ("http", "https"):
        return "فقط http:// و https:// مجاز است"
    host = parts.hostname
    if not host:
        return "آدرس باید نام میزبان داشته باشد"
    if _override_enabled(_LOCAL_FETCH_OVERRIDE):
        return None
    try:
        port = parts.port or (443 if parts.scheme.lower() == "https" else 80)
    except ValueError:
        return "پورت نامعتبر است"
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        return "نام میزبان قابل تبدیل نیست: %s (%s)" % (host, exc)
    addresses = sorted({info[4][0] for info in infos})
    if not addresses:
        return "نام میزبان قابل تبدیل نیست: %s" % host
    for address in addresses:
        if _ip_is_blocked(address):
            return (
                "آدرس وب مسدود شد: %s به شبکهٔ محلی/خصوصی اشاره می‌کند (%s) — "
                "برای اجازهٔ صریح %s=1 را تنظیم کنید."
                % (host, address, _LOCAL_FETCH_OVERRIDE)
            )
    return None


# ---------------------------------------------------------------------------
# safe tools
# ---------------------------------------------------------------------------

def _tool_health(args: dict) -> dict:
    return {
        "ollama": _ping(OLLAMA_URL.rstrip("/") + "/api/tags"),
        "litellm": _ping(LITELLM_URL.rstrip("/") + "/models"),
    }


def _tool_gpu_status(args: dict) -> dict:
    out = _run_nvidia_smi(
        ["--query-gpu=name,memory.total,memory.free,utilization.gpu", "--format=csv,noheader"]
    )
    temp_out = _run_nvidia_smi(["--query-gpu=temperature.gpu", "--format=csv,noheader"])

    gpus = []
    if out:
        lines = [line for line in out.splitlines() if line.strip()]
        temps = [line.strip() for line in (temp_out or "").splitlines() if line.strip()]
        for i, line in enumerate(lines):
            parts = [p.strip() for p in line.split(",")]
            gpus.append(
                {
                    "name": parts[0] if len(parts) > 0 else None,
                    "memory_total": parts[1] if len(parts) > 1 else None,
                    "memory_free": parts[2] if len(parts) > 2 else None,
                    "gpu_util": parts[3] if len(parts) > 3 else None,
                    "temperature": temps[i] if i < len(temps) else None,
                }
            )
    return {"gpus": gpus}


def _tool_ram_status(args: dict) -> dict:
    info = {}
    try:
        with open("/proc/meminfo", "r", encoding="utf-8") as handle:
            for line in handle:
                if ":" in line:
                    key, _, value = line.partition(":")
                    info[key.strip()] = value.strip()
        total_kb = int(info.get("MemTotal", "0").split()[0]) if info.get("MemTotal") else 0
        avail_kb = int(info.get("MemAvailable", "0").split()[0]) if info.get("MemAvailable") else 0
    except (OSError, ValueError, IndexError):
        total_kb = 0
        avail_kb = 0
    return {
        "ram_total": total_kb * 1024,
        "ram_available": avail_kb * 1024,
    }


def _tool_disk_status(args: dict) -> dict:
    try:
        usage = shutil.disk_usage("/")
        return {
            "total": usage.total,
            "used": usage.used,
            "free": usage.free,
        }
    except OSError as exc:
        return {"error": str(exc)}


def _tool_cpu_status(args: dict) -> dict:
    load = os.getloadavg() if hasattr(os, "getloadavg") else None
    return {
        "cpu_count": os.cpu_count(),
        "load": list(load) if load is not None else None,
    }


def _tool_list_files(args: dict) -> Any:
    path = args.get("path", ".")
    resolved, denied = _guard_path(path)
    if denied:
        return {"error": denied}
    try:
        return sorted(os.listdir(resolved))
    except OSError as exc:
        return {"error": str(exc)}


def _tool_read_file(args: dict) -> Any:
    path = args.get("path")
    if not path:
        return {"error": "path is required"}
    resolved, denied = _guard_path(path)
    if denied:
        return {"error": denied}
    try:
        with open(resolved, "rb") as handle:
            raw = handle.read(_MAX_READ_BYTES + 1)
    except OSError as exc:
        return {"error": str(exc)}
    truncated = len(raw) > _MAX_READ_BYTES
    if truncated:
        raw = raw[:_MAX_READ_BYTES]
    text = raw.decode("utf-8", errors="replace")
    if truncated:
        text += (
            "\n\n---\n[... محتوا بریده شد (truncated at 200KB): "
            "فقط ۲۰۰ کیلوبایت اول فایل خوانده شد.]"
        )
    return text



def _tool_time_now(args: dict) -> dict:
    import datetime
    now = datetime.datetime.now().astimezone()
    return {"iso": now.isoformat(), "unix": int(now.timestamp())}


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Leave 3xx responses to the caller so every hop can be re-validated."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _tool_web_fetch(args: dict) -> dict:
    url = (args or {}).get("url", "")
    current = url
    opener = urllib.request.build_opener(_NoRedirectHandler())
    for hop in range(_MAX_REDIRECTS + 1):
        error = _check_fetch_url(current)
        if error:
            return {"error": error}
        try:
            request = urllib.request.Request(
                current, headers={"User-Agent": "ARXOS/1.0"}
            )
            with opener.open(request, timeout=15) as response:
                raw = response.read(20000)
                content_type = response.headers.get("content-type", "")
        except urllib.error.HTTPError as exc:
            location = exc.headers.get("Location") if exc.headers else None
            if (
                exc.code in (301, 302, 303, 307, 308)
                and location
                and hop < _MAX_REDIRECTS
            ):
                current = urllib.parse.urljoin(current, location)
                continue
            return {"error": "HTTP %s: %s" % (exc.code, exc.reason)}
        except Exception as exc:
            return {"error": str(exc)}
        text = raw.decode("utf-8", errors="replace")
        return {"url": current, "content_type": content_type, "text": text[:8000]}
    return {"error": "تعداد ریدایرکت‌ها بیش از حد مجاز است"}


def _tool_open_url(args: dict) -> dict:
    url = (args or {}).get("url", "")
    if not isinstance(url, str) or not (url.startswith("http://") or url.startswith("https://")):
        return {"error": "url must start with http:// or https://"}
    try:
        subprocess.Popen(["xdg-open", url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return {"opened": url}
    except Exception as e:
        return {"error": str(e)}

def _tool_audio_status(args: dict) -> dict:
    def run(cmd):
        try:
            p = subprocess.run(cmd, capture_output=True, text=True, timeout=8)
            return (p.stdout or p.stderr or '').strip()[:2000]
        except Exception as e:
            return str(e)
    return {
        "pactl_sinks": run(["bash", "-lc", "pactl list short sinks"]),
        "pactl_sources": run(["bash", "-lc", "pactl list short sources"]),
        "wpctl_status": run(["bash", "-lc", "wpctl status | head -40"]),
        "aplay": run(["bash", "-lc", "aplay -l | head -20"]),
        "arecord": run(["bash", "-lc", "arecord -l | head -20"]),
    }

def _tool_battery_status(args: dict) -> dict:
    def run(cmd):
        try:
            p=subprocess.run(cmd,capture_output=True,text=True,timeout=8); return (p.stdout or p.stderr).strip()[:2000]
        except Exception as e: return str(e)
    return {"upower": run(["bash","-lc","upower -i $(upower -e | grep BAT | head -1) 2>/dev/null | head -40 || echo no_upower"])}

def _tool_net_status(args: dict) -> dict:
    def run(cmd):
        try:
            p=subprocess.run(cmd,capture_output=True,text=True,timeout=8); return (p.stdout or p.stderr).strip()[:2000]
        except Exception as e: return str(e)
    return {"ip": run(["bash","-lc","ip -br a | head -10"]), "ping": run(["bash","-lc","ping -c1 -W2 1.1.1.1 2>/dev/null | tail -2 || echo no_ping"])}

def _tool_sensors_status(args: dict) -> dict:
    def run(cmd):
        try:
            p=subprocess.run(cmd,capture_output=True,text=True,timeout=8); return (p.stdout or p.stderr).strip()[:2000]
        except Exception as e: return str(e)
    return {"sensors": run(["bash","-lc","sensors 2>/dev/null | head -40 || echo no_sensors"]), "thermal": run(["bash","-lc","ls /sys/class/thermal/ 2>/dev/null | head -10 || echo no_thermal"])}

def _tool_detect_faces(args: dict) -> dict:
    path = (args or {}).get("path")
    if not path: return {"error":"path is required"}
    try:
        import cv2
        img = cv2.imread(path)
        if img is None: return {"error":"cannot read image"}
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        cascade = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
        faces = cascade.detectMultiScale(gray, 1.2, 4)
        return {"count": int(len(faces)), "faces":[{"x":int(x),"y":int(y),"w":int(w),"h":int(h)} for x,y,w,h in faces[:20]]}
    except Exception as e:
        return {"error": str(e)}

# ---------------------------------------------------------------------------
# unsafe tools
# ---------------------------------------------------------------------------

def _tool_run_command(args: dict) -> dict:
    command = args.get("command")
    if not command or not isinstance(command, str):
        return {"stdout": "", "stderr": "command is required", "returncode": None}
    timeout = args.get("timeout", 30)
    if not isinstance(timeout, int) or timeout <= 0:
        timeout = 30
    try:
        cmd = shlex.split(command)
    except ValueError as exc:
        return {"stdout": "", "stderr": str(exc), "returncode": None}
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=timeout,
        )
        return {"stdout": proc.stdout, "stderr": proc.stderr, "returncode": proc.returncode}
    except subprocess.TimeoutExpired as exc:
        stdout = exc.stdout if isinstance(exc.stdout, str) else ""
        stderr = exc.stderr if isinstance(exc.stderr, str) else ""
        return {"stdout": stdout, "stderr": (stderr + " (timeout)") if stderr else "timeout", "returncode": None}
    except OSError as exc:
        return {"stdout": "", "stderr": str(exc), "returncode": None}


def _tool_write_file(args: dict) -> dict:
    path = args.get("path")
    content = args.get("content", "")
    if not path:
        return {"error": "path is required"}
    if not isinstance(content, str):
        return {"error": "content must be a string"}
    resolved, denied = _guard_path(path)
    if denied:
        return {"error": denied}
    try:
        os.makedirs(resolved.parent, exist_ok=True)
        with open(resolved, "w", encoding="utf-8") as handle:
            handle.write(content)
    except OSError as exc:
        return {"error": str(exc)}
    return {"success": True, "path": path, "chars": len(content)}


def _tool_kill_process(args: dict) -> dict:
    pid = args.get("pid")
    if pid is None:
        return {"success": False, "error": "pid is required"}
    try:
        pid = int(pid)
    except (TypeError, ValueError):
        return {"success": False, "error": "pid must be an integer"}
    try:
        os.kill(pid, 15)
    except ProcessLookupError:
        return {"success": False, "error": "process %d not found" % pid}
    except PermissionError:
        return {"success": False, "error": "permission denied for pid %d" % pid}
    except OSError as exc:
        return {"success": False, "error": str(exc)}
    return {"success": True, "pid": pid}


# ---------------------------------------------------------------------------
# tool definitions
# ---------------------------------------------------------------------------

def get_system_tools():
    """Return the list of system tools (safe and unsafe)."""
    return [
        Tool(
            name="health",
            description="Check Ollama and LiteLLM service status",
            parameters=_schema({}, []),
            safe=True,
            run=_tool_health,
        ),
        Tool(
            name="gpu_status",
            description="Show GPU status (name, memory, utilization, temperature)",
            parameters=_schema({}, []),
            safe=True,
            run=_tool_gpu_status,
        ),
        Tool(
            name="ram_status",
            description="Show RAM total and available memory",
            parameters=_schema({}, []),
            safe=True,
            run=_tool_ram_status,
        ),
        Tool(
            name="disk_status",
            description="Show disk usage",
            parameters=_schema({}, []),
            safe=True,
            run=_tool_disk_status,
        ),
        Tool(
            name="cpu_status",
            description="Show CPU count and load average",
            parameters=_schema({}, []),
            safe=True,
            run=_tool_cpu_status,
        ),
        Tool(
            name="time_now",
            description="Return current local time (ISO and unix timestamp)",
            parameters=_schema({}, []),
            safe=True,
            run=_tool_time_now,
        ),
        Tool(
            name="web_fetch",
            description="Fetch a public http(s) URL and return text (read-only, max 8k chars; private/local addresses blocked)",
            parameters=_schema({"url": {"type": "string"}}, ["url"]),
            safe=True,
            run=_tool_web_fetch,
        ),
        Tool(
            name="list_files",
            description="List file names in a directory (sensitive locations blocked)",
            parameters=_schema({"path": {"type": "string"}}, ["path"]),
            safe=True,
            run=_tool_list_files,
        ),
        Tool(
            name="read_file",
            description="Read a file (max 200KB, truncation noted; sensitive paths blocked)",
            parameters=_schema({"path": {"type": "string"}}, ["path"]),
            safe=True,
            run=_tool_read_file,
        ),
        Tool(
            name="run_command",
            description="Run a command via subprocess (no shell)",
            parameters=_schema(
                {"command": {"type": "string"}, "timeout": {"type": "integer", "default": 30}},
                ["command"],
            ),
            safe=False,
            run=_tool_run_command,
        ),
        Tool(
            name="write_file",
            description="Write content to a file (creates parent dirs; sensitive paths blocked)",
            parameters=_schema(
                {"path": {"type": "string"}, "content": {"type": "string"}},
                ["path", "content"],
            ),
            safe=False,
            run=_tool_write_file,
        ),
        Tool(
            name="kill_process",
            description="Kill a process by pid (SIGTERM)",
            parameters=_schema({"pid": {"type": "integer"}}, ["pid"]),
            safe=False,
            run=_tool_kill_process,
        ),
        Tool(
            name="audio_status",
            description="Check local audio devices (sinks/sources/mic) via pactl/wpctl/aplay/arecord",
            parameters=_schema({}, []),
            safe=True,
            run=_tool_audio_status,
        ),        Tool(
            name="battery_status",
            description="Check battery status (upower)",
            parameters=_schema({}, []),
            safe=True,
            run=_tool_battery_status,
        ),
        Tool(
            name="net_status",
            description="Check network interfaces and connectivity",
            parameters=_schema({}, []),
            safe=True,
            run=_tool_net_status,
        ),
        Tool(
            name="sensors_status",
            description="Check thermal/sensors output",
            parameters=_schema({}, []),
            safe=True,
            run=_tool_sensors_status,
        ),        Tool(
            name="detect_faces",
            description="Detect faces in an image file (OpenCV Haar). args: {path}",
            parameters=_schema({"path": {"type": "string"}}, ["path"]),
            safe=True,
            run=_tool_detect_faces,
        ),
        Tool(
            name="open_url",
            description="Open a URL in the default browser (requires confirmation)",
            parameters=_schema({"url": {"type": "string"}}, ["url"]),
            safe=False,
            run=_tool_open_url,
        ),
    ]


def register_system_tools(registry) -> None:
    """Register all system tools into a ToolRegistry."""
    for tool in get_system_tools():
        registry.register(tool)
