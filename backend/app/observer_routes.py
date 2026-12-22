"""Read-only Live Screen Observer routes (Phase 1).

Strictly observation-only: reuses existing in-memory screen capture and
sensitive-window protections with zero mouse, keyboard, app-launch, or
filesystem write imports.
"""

from __future__ import annotations

import asyncio
import os
import time
from typing import Any

from fastapi import APIRouter, Header, HTTPException

from .computer.screen import capture_screen, get_screen_dimensions
from .computer.windows_api import get_active_window

router = APIRouter(prefix="/api/v1/observer", tags=["observer"])


def _require_token(token: str | None) -> None:
    expected = os.getenv("JARVIS_TOOL_TOKEN", "").strip()
    if not expected:
        raise HTTPException(
            status_code=503,
            detail="Set JARVIS_TOOL_TOKEN in backend/.env to enable screen observation.",
        )
    if not token or token.strip() != expected:
        raise HTTPException(status_code=401, detail="Invalid tool token.")


@router.get("/status")
async def observer_status() -> dict[str, Any]:
    return {
        "ok": True,
        "read_only": True,
        "persisted": False,
        "token_configured": bool(os.getenv("JARVIS_TOOL_TOKEN", "").strip()),
        "screen": get_screen_dimensions(),
        "active_window": get_active_window().get("title", ""),
    }


@router.get("/frame")
async def observer_frame(
    max_width: int = 1024,
    quality: int = 68,
    x_jarvis_tool_token: str | None = Header(default=None),
) -> dict[str, Any]:
    """Captures one temporary in-memory JPEG frame (never written to disk)."""
    _require_token(x_jarvis_tool_token)

    bounded_width = max(480, min(1440, int(max_width)))
    bounded_quality = max(40, min(85, int(quality)))
    captured_at_ms = int(time.time() * 1000)

    active = await asyncio.to_thread(get_active_window)
    shot = await asyncio.to_thread(
        capture_screen,
        monitor_index=1,
        max_width=bounded_width,
        quality=bounded_quality,
        include_base64=True,
    )

    if not shot.get("ok"):
        return {
            "ok": False,
            "blocked": shot.get("error") == "SENSITIVE_WINDOW_BLOCKED",
            "error": shot.get("error", "CAPTURE_FAILED"),
            "message": shot.get("message", "Could not capture screen."),
            "captured_at": captured_at_ms,
            "persisted": False,
        }

    return {
        "ok": True,
        "blocked": False,
        "captured_at": captured_at_ms,
        "persisted": False,
        "active_window": active.get("title", "") or shot.get("active_window", ""),
        "process_name": active.get("process_name", ""),
        "bounds": shot.get("bounds"),
        "image": shot.get("image"),
    }
