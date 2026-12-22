"""Lightweight, read-only system metrics & active window endpoint for ULTRON HUD.

Computes metrics on demand using already-installed psutil (zero background
threads, zero duplicate observers, zero disk writes).
"""

from __future__ import annotations

import shutil
import subprocess
import time
from typing import Any

from fastapi import APIRouter

from .computer.windows_api import get_active_window

router = APIRouter(prefix="/api/v1/hud", tags=["hud"])

# Cache optional GPU probe so we never spawn subprocesses frequently.
_gpu_cache: dict[str, Any] = {"at": 0.0, "value": None}
_GPU_CACHE_TTL_S = 10.0


def _read_gpu_metrics() -> dict[str, Any] | None:
    now = time.monotonic()
    if now - float(_gpu_cache["at"]) < _GPU_CACHE_TTL_S:
        return _gpu_cache["value"]

    value: dict[str, Any] | None = None
    nvidia_smi = shutil.which("nvidia-smi")
    if nvidia_smi:
        try:
            proc = subprocess.run(  # noqa: S603 - fixed binary & args, shell=False
                [
                    nvidia_smi,
                    "--query-gpu=name,utilization.gpu,memory.used,memory.total",
                    "--format=csv,noheader,nounits",
                ],
                capture_output=True,
                text=True,
                timeout=1.5,
            )
            if proc.returncode == 0 and proc.stdout.strip():
                parts = [p.strip() for p in proc.stdout.splitlines()[0].split(",")]
                if len(parts) >= 4:
                    value = {
                        "name": parts[0],
                        "util_percent": float(parts[1]),
                        "mem_used_mb": float(parts[2]),
                        "mem_total_mb": float(parts[3]),
                    }
        except Exception:
            value = None

    _gpu_cache["at"] = now
    _gpu_cache["value"] = value
    return value


def _read_network_metrics() -> dict[str, Any]:
    import psutil

    connected = False
    try:
        stats = psutil.net_if_stats()
        for iface, st in stats.items():
            low = iface.lower()
            if "loopback" in low or low == "lo":
                continue
            if st.isup:
                connected = True
                break
    except Exception:
        pass

    sent_mb = 0.0
    recv_mb = 0.0
    try:
        io = psutil.net_io_counters()
        sent_mb = round(io.bytes_sent / (1024 * 1024), 1)
        recv_mb = round(io.bytes_recv / (1024 * 1024), 1)
    except Exception:
        pass

    return {
        "connected": connected,
        "sent_mb": sent_mb,
        "recv_mb": recv_mb,
    }


def collect_hud_metrics() -> dict[str, Any]:
    import psutil

    cpu_percent = round(float(psutil.cpu_percent(interval=None)), 1)
    vm = psutil.virtual_memory()
    batt = psutil.sensors_battery()
    active = get_active_window()

    return {
        "ok": True,
        "captured_at": int(time.time() * 1000),
        "cpu_percent": cpu_percent,
        "ram": {
            "percent": round(float(vm.percent), 1),
            "used_gb": round(vm.used / (1024 ** 3), 1),
            "total_gb": round(vm.total / (1024 ** 3), 1),
        },
        "gpu": _read_gpu_metrics(),
        "battery": (
            {
                "percent": round(float(batt.percent), 0),
                "plugged": bool(batt.power_plugged),
            }
            if batt is not None
            else None
        ),
        "network": _read_network_metrics(),
        "active_window": {
            "title": str(active.get("title") or ""),
            "process_name": str(active.get("process_name") or ""),
        },
    }


@router.get("/metrics")
async def hud_metrics() -> dict[str, Any]:
    return collect_hud_metrics()
