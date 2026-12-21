"""Hardware information collection for ARX AI."""

from __future__ import annotations

import os
import re
import shutil
import subprocess
from typing import Any, Dict, List, Optional

_NUMBER_RE = re.compile(r"-?\d+(?:\.\d+)?")


def _run_command(args: List[str], timeout: float = 10) -> Optional[str]:
    """Run a command and return its stdout, or None on failure."""
    try:
        proc = subprocess.run(
            args,
            capture_output=True,
            text=True,
            timeout=timeout,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if proc.returncode != 0:
        return None
    return proc.stdout.strip()


def _first_number(text: Any) -> Optional[Any]:
    """Extract the first number found in a string (e.g. '6144 MiB' -> 6144)."""
    if text is None:
        return None
    match = _NUMBER_RE.search(str(text))
    if not match:
        return None
    try:
        value = float(match.group(0))
    except ValueError:
        return None
    if value.is_integer():
        return int(value)
    return value


def _parse_gpu_line(line: str) -> Dict[str, Any]:
    """Parse one csv line: name, memory.total, memory.free, utilization.gpu."""
    info: Dict[str, Any] = {
        "name": None,
        "vram_total": None,
        "vram_free": None,
        "util": None,
        "temp": None,
    }
    parts = [part.strip() for part in line.split(",")]
    if not parts or not any(parts):
        return info
    if len(parts) >= 4:
        # name, memory.total, memory.free, utilization.gpu
        # (the name may itself contain commas, so take the last three as values)
        info["vram_total"] = _first_number(parts[-3])
        info["vram_free"] = _first_number(parts[-2])
        info["util"] = _first_number(parts[-1])
        if len(parts) > 4:
            info["name"] = ", ".join(p for p in parts[:-3] if p) or None
        else:
            info["name"] = parts[0] or None
    elif len(parts) == 1:
        info["name"] = parts[0] or None
    return info


def get_gpu_info() -> Optional[Dict[str, Any]]:
    """Collect GPU info via nvidia-smi; returns None if unavailable."""
    out = _run_command(
        [
            "nvidia-smi",
            "--query-gpu=name,memory.total,memory.free,utilization.gpu",
            "--format=csv,noheader",
        ]
    )
    if not out:
        return None
    lines = [line.strip() for line in out.splitlines() if line.strip()]
    if not lines:
        return None
    info = _parse_gpu_line(lines[0])

    temp_out = _run_command(
        ["nvidia-smi", "--query-gpu=temperature.gpu", "--format=csv,noheader"]
    )
    if temp_out:
        for line in temp_out.splitlines():
            value = _first_number(line)
            if value is not None:
                info["temp"] = value
                break
    return info


def _read_meminfo(path: str = "/proc/meminfo") -> Dict[str, int]:
    values: Dict[str, int] = {}
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as handle:
            for line in handle:
                if ":" not in line:
                    continue
                key, _, value = line.partition(":")
                parts = value.split()
                if not parts:
                    continue
                try:
                    values[key.strip()] = int(parts[0])
                except ValueError:
                    continue
    except OSError:
        pass
    return values


def _ram_info() -> tuple:
    """Return (ram_total_mib, ram_free_mib) from /proc/meminfo."""
    values = _read_meminfo()
    total_kb = values.get("MemTotal")
    free_kb = values.get("MemAvailable", values.get("MemFree"))
    ram_total = int(total_kb // 1024) if total_kb is not None else None
    ram_free = int(free_kb // 1024) if free_kb is not None else None
    return ram_total, ram_free


def _bytes_to_mib(num: int) -> int:
    return int(num // (1024 * 1024))


def _disk_entries() -> List[Dict[str, Any]]:
    """Disk usage for '/' (total/used/free in MiB plus byte values)."""
    entries: List[Dict[str, Any]] = []
    for path in ("/",):
        try:
            usage = shutil.disk_usage(path)
        except OSError:
            continue
        total = usage.total
        free = usage.free
        used = total - free
        entry: Dict[str, Any] = {
            "path": path,
            "total": _bytes_to_mib(total),
            "used": _bytes_to_mib(used),
            "free": _bytes_to_mib(free),
            "total_bytes": int(total),
            "used_bytes": int(used),
            "free_bytes": int(free),
        }
        entries.append(entry)
    return entries


def get_hardware() -> Dict[str, Any]:
    """Collect hardware information into a dict."""
    gpu = get_gpu_info()
    ram_total, ram_free = _ram_info()

    cpu_count = os.cpu_count() or 0
    try:
        load = list(os.getloadavg())
    except (AttributeError, OSError):
        load = []

    disks = _disk_entries()

    warnings: List[str] = []
    if gpu is not None:
        vram_free = gpu.get("vram_free")
        if vram_free is not None and vram_free < 1024:
            warnings.append("vram_low")
    if ram_free is not None and ram_free < 2048:
        warnings.append("ram_low")

    return {
        "gpu": gpu,
        "ram_total": ram_total,
        "ram_free": ram_free,
        "cpu_count": cpu_count,
        "load": load,
        "disks": disks,
        "warnings": warnings,
    }


__all__ = ["get_hardware", "get_gpu_info", "_ram_info"]
