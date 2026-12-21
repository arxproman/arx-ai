"""Read-only local hardware profile and model memory estimates."""
import os
import shutil
import subprocess


def profile(workspace="."):
    ram = None
    try:
        with open("/proc/meminfo", encoding="utf8") as f:
            fields = dict(line.split(":", 1) for line in f if ":" in line)
        ram = int(fields["MemAvailable"].split()[0]) * 1024
    except (OSError, KeyError, ValueError):
        pass
    gpus = []
    try:
        result = subprocess.run(
            ["nvidia-smi", "--query-gpu=name,memory.free,memory.total", "--format=csv,noheader,nounits"],
            capture_output=True, text=True, timeout=3, check=True)
        for line in result.stdout.splitlines():
            name, free, total = [part.strip() for part in line.rsplit(",", 2)]
            gpus.append({"name": name, "free_bytes": int(free)*1048576,
                         "total_bytes": int(total)*1048576})
    except (OSError, ValueError, subprocess.SubprocessError):
        pass
    return {"cpu_count": os.cpu_count(), "available_ram_bytes": ram,
            "disk_free_bytes": shutil.disk_usage(workspace).free, "gpus": gpus}


def recommend(models, hardware):
    """Conservative estimates. Caller supplies verified model metadata in bytes."""
    ram = hardware.get("available_ram_bytes")
    if not ram:
        return []
    choices = []
    for model in models:
        required = model.get("memory_bytes")
        if not isinstance(required, int) or required <= 0:
            continue
        if required <= ram * 0.65:
            gpu_fit = any(required <= g["free_bytes"] * 0.85 for g in hardware.get("gpus", []))
            choices.append({**model, "estimated_gpu_fit": gpu_fit})
    return choices
