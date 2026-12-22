"""FastAPI routes for the local Windows Computer-Use Agent companion."""

from __future__ import annotations

import asyncio
import threading
from typing import Any

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from .computer.agent import DEFAULT_COMPUTER_USE_MODEL, run_computer_task
from .computer.policy import DEFAULT_MAX_ACTIONS, DEFAULT_MAX_MODEL_CALLS, classify_action_risk
from .computer.screen import capture_screen, get_screen_dimensions
from .computer.tools import COMPUTER_TOOL_NAMES, execute_computer_tool
from .computer.ui_automation import get_ui_tree
from .computer.windows_api import get_active_window, list_open_windows
from .computer.workspace_files import default_workspace_dir

router = APIRouter(prefix="/api/v1/computer", tags=["computer"])

_cancel_event = threading.Event()
_action_lock = asyncio.Lock()


def _require_token(token: str | None) -> None:
    import os

    expected = os.getenv("JARVIS_TOOL_TOKEN", "").strip()
    if not expected:
        raise HTTPException(
            status_code=503,
            detail="Set JARVIS_TOOL_TOKEN in backend/.env to enable local computer control.",
        )
    if not token or token.strip() != expected:
        raise HTTPException(status_code=401, detail="Invalid tool token.")


class ComputerActionBody(BaseModel):
    tool: str = Field(min_length=1, max_length=64)
    args: dict[str, Any] = Field(default_factory=dict)
    approved: bool = False


class ComputerRunBody(BaseModel):
    objective: str = Field(min_length=1, max_length=600)
    max_model_calls: int = Field(default=DEFAULT_MAX_MODEL_CALLS, ge=1, le=20)
    max_actions: int = Field(default=DEFAULT_MAX_ACTIONS, ge=1, le=20)
    screen_sharing_enabled: bool = False


@router.get("/status")
async def computer_status() -> dict[str, Any]:
    return {
        "ok": True,
        "tools": list(COMPUTER_TOOL_NAMES),
        "default_model": DEFAULT_COMPUTER_USE_MODEL,
        "default_limits": {
            "max_model_calls": DEFAULT_MAX_MODEL_CALLS,
            "max_actions": DEFAULT_MAX_ACTIONS,
        },
        "screen": get_screen_dimensions(),
        "active_window": get_active_window().get("title", ""),
        "workspace_dir": str(default_workspace_dir()),
        "token_configured": bool(__import__("os").getenv("JARVIS_TOOL_TOKEN", "").strip()),
    }


@router.get("/observe")
async def computer_observe(
    include_ui_tree: bool = True,
    include_screenshot: bool = False,
    x_jarvis_tool_token: str | None = Header(default=None),
) -> dict[str, Any]:
    _require_token(x_jarvis_tool_token)
    data: dict[str, Any] = {
        "ok": True,
        "active_window": get_active_window(),
        "open_windows": list_open_windows(limit=20).get("windows", []),
        "screen": get_screen_dimensions(),
    }
    if include_ui_tree:
        data["ui_tree"] = get_ui_tree(max_depth=2, max_elements=40)
    if include_screenshot:
        data["screenshot"] = capture_screen(include_base64=True)
    return data


@router.post("/action")
async def computer_action(
    body: ComputerActionBody,
    x_jarvis_tool_token: str | None = Header(default=None),
) -> dict[str, Any]:
    _require_token(x_jarvis_tool_token)
    if body.tool not in COMPUTER_TOOL_NAMES:
        raise HTTPException(status_code=400, detail="Unknown computer tool.")
    async with _action_lock:
        assessment = classify_action_risk(body.tool, body.args)
        outcome = await asyncio.to_thread(
            execute_computer_tool,
            body.tool,
            body.args,
            approved=body.approved,
        )
    return {
        "assessment": assessment,
        "outcome": outcome,
    }


@router.post("/run")
async def computer_run(
    body: ComputerRunBody,
    x_jarvis_tool_token: str | None = Header(default=None),
) -> dict[str, Any]:
    _require_token(x_jarvis_tool_token)
    _cancel_event.clear()
    result = await asyncio.to_thread(
        run_computer_task,
        body.objective,
        max_model_calls=body.max_model_calls,
        max_actions=body.max_actions,
        screen_sharing_enabled=body.screen_sharing_enabled,
        cancel_event=_cancel_event,
    )
    return result.model_dump()


@router.post("/stop")
async def computer_stop(
    x_jarvis_tool_token: str | None = Header(default=None),
) -> dict[str, Any]:
    _require_token(x_jarvis_tool_token)
    _cancel_event.set()
    return {"ok": True, "stopping": True}
