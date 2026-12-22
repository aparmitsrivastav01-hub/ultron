"""In-memory screen capture using MSS + Pillow. No disk persistence by default."""

from __future__ import annotations

import base64
import io
from typing import Any

from .policy import is_sensitive_window


def get_screen_dimensions() -> dict[str, int]:
    """Returns primary monitor and virtual desktop bounds."""
    import mss

    with mss.MSS() as sct:
        virtual = sct.monitors[0]
        primary = sct.monitors[1] if len(sct.monitors) > 1 else virtual
        return {
            "left": int(virtual["left"]),
            "top": int(virtual["top"]),
            "width": int(virtual["width"]),
            "height": int(virtual["height"]),
            "primary_width": int(primary["width"]),
            "primary_height": int(primary["height"]),
        }


def validate_coordinates(x: int, y: int) -> tuple[bool, str]:
    """Ensures coordinates lie strictly within the active virtual desktop."""
    bounds = get_screen_dimensions()
    if not (bounds["left"] <= x < bounds["left"] + bounds["width"]):
        return False, f"X coordinate {x} is outside screen bounds [{bounds['left']}, {bounds['left'] + bounds['width']})."
    if not (bounds["top"] <= y < bounds["top"] + bounds["height"]):
        return False, f"Y coordinate {y} is outside screen bounds [{bounds['top']}, {bounds['top'] + bounds['height']})."
    return True, ""


def _encode_shot(raw_bytes: bytes, size: tuple[int, int], max_width: int, quality: int) -> dict[str, Any]:
    from PIL import Image

    img = Image.frombytes("RGB", size, raw_bytes, "raw", "BGRX")
    orig_w, orig_h = img.size
    if orig_w > max_width:
        ratio = max_width / float(orig_w)
        img = img.resize((max_width, max(1, int(orig_h * ratio))), Image.Resampling.LANCZOS)

    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=max(40, min(90, quality)), optimize=True)
    encoded = base64.b64encode(buf.getvalue()).decode("ascii")
    return {
        "mime": "image/jpeg",
        "base64": encoded,
        "width": img.size[0],
        "height": img.size[1],
        "original_width": orig_w,
        "original_height": orig_h,
        "bytes": len(buf.getvalue()),
        "persisted": False,
    }


def capture_screen(
    *,
    monitor_index: int = 1,
    max_width: int = 1280,
    quality: int = 72,
    include_base64: bool = True,
) -> dict[str, Any]:
    """Captures a temporary in-memory screenshot (never written to disk)."""
    import mss

    from .windows_api import get_active_window

    active = get_active_window()
    if is_sensitive_window(active.get("title", ""), active.get("process_name", "")):
        return {
            "ok": False,
            "error": "SENSITIVE_WINDOW_BLOCKED",
            "message": "Refused to capture a sensitive security/password window.",
            "persisted": False,
        }

    with mss.MSS() as sct:
        idx = monitor_index if 0 <= monitor_index < len(sct.monitors) else 1
        mon = sct.monitors[idx]
        shot = sct.grab(mon)
        meta = {
            "ok": True,
            "monitor": idx,
            "bounds": {
                "left": int(mon["left"]),
                "top": int(mon["top"]),
                "width": int(mon["width"]),
                "height": int(mon["height"]),
            },
            "active_window": active.get("title", ""),
            "persisted": False,
        }
        if include_base64:
            meta["image"] = _encode_shot(shot.raw, shot.size, max_width=max_width, quality=quality)
        return meta


def capture_active_window(
    *,
    max_width: int = 1280,
    quality: int = 75,
    include_base64: bool = True,
) -> dict[str, Any]:
    """Captures only the foreground window region in memory."""
    import mss

    from .windows_api import get_active_window

    active = get_active_window()
    if not active.get("ok"):
        return {"ok": False, "error": "NO_ACTIVE_WINDOW", "message": "No foreground window detected."}

    if is_sensitive_window(active.get("title", ""), active.get("process_name", "")):
        return {
            "ok": False,
            "error": "SENSITIVE_WINDOW_BLOCKED",
            "message": "Refused to capture a sensitive security/password window.",
            "persisted": False,
        }

    bounds = active.get("bounds") or {}
    left = int(bounds.get("left", 0))
    top = int(bounds.get("top", 0))
    width = int(bounds.get("width", 0))
    height = int(bounds.get("height", 0))
    if width <= 0 or height <= 0:
        return {"ok": False, "error": "INVALID_WINDOW_BOUNDS", "message": "Active window has zero size."}

    screen = get_screen_dimensions()
    clamped_left = max(screen["left"], left)
    clamped_top = max(screen["top"], top)
    clamped_right = min(screen["left"] + screen["width"], left + width)
    clamped_bottom = min(screen["top"] + screen["height"], top + height)
    region = {
        "left": clamped_left,
        "top": clamped_top,
        "width": max(1, clamped_right - clamped_left),
        "height": max(1, clamped_bottom - clamped_top),
    }

    with mss.MSS() as sct:
        shot = sct.grab(region)
        meta: dict[str, Any] = {
            "ok": True,
            "title": active.get("title", ""),
            "process_name": active.get("process_name", ""),
            "bounds": region,
            "persisted": False,
        }
        if include_base64:
            meta["image"] = _encode_shot(shot.raw, shot.size, max_width=max_width, quality=quality)
        return meta
