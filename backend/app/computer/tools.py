"""Restricted tool registry for Phase 1 computer-use actions + LangChain export."""

from __future__ import annotations

import json
import time
from typing import Any

from .input_control import (
    click,
    double_click,
    drag_and_drop,
    key_combination,
    keyboard_shortcut,
    move_cursor,
    press_key,
    right_click,
    scroll,
    type_text,
)
from .policy import classify_action_risk
from .screen import capture_active_window, capture_screen
from .ui_automation import click_element, get_ui_tree, inspect_ui_element
from .windows_api import (
    close_application,
    focus_application,
    get_active_window,
    get_application_info,
    get_window_bounds,
    list_open_windows,
    maximize_window,
    minimize_window,
    open_application,
    resize_window,
    switch_window,
)
from .workspace_files import create_file, get_vscode_workspace, list_workspace_files, read_workspace_file

COMPUTER_TOOL_NAMES = (
    # Screen observation
    "capture_screen",
    "capture_active_window",
    "get_active_window",
    "list_open_windows",
    "get_ui_tree",
    "inspect_ui_element",
    # Application control
    "open_application",
    "focus_application",
    "close_application",
    "switch_window",
    "get_application_info",
    # Mouse control
    "click",
    "double_click",
    "right_click",
    "move_cursor",
    "scroll",
    "drag_and_drop",
    # UI Automation click
    "click_element",
    "click_coordinate",
    # Keyboard control
    "type_text",
    "press_key",
    "keyboard_shortcut",
    "key_combination",
    # Window management
    "maximize_window",
    "minimize_window",
    "resize_window",
    "get_window_bounds",
    # Safe workspace discovery & file tools
    "get_vscode_workspace",
    "list_workspace_files",
    "create_file",
    "read_workspace_file",
)


def execute_computer_tool(
    name: str,
    args: dict[str, Any] | None = None,
    *,
    approved: bool = False,
) -> dict[str, Any]:
    """Executes one allowlisted computer tool with risk checks and timing."""
    params = args or {}
    t0 = time.monotonic()

    assessment = classify_action_risk(name, params)
    if assessment["risk"] == "blocked":
        return {
            "ok": False,
            "action_status": "blocked",
            "tool": name,
            "risk": "blocked",
            "error": "ACTION_BLOCKED",
            "message": assessment["reason"],
            "elapsed_ms": round((time.monotonic() - t0) * 1000, 1),
        }

    if assessment["risk"] == "needs_confirmation" and not approved:
        return {
            "ok": False,
            "action_status": "approval_required",
            "tool": name,
            "risk": "needs_confirmation",
            "error": "APPROVAL_REQUIRED",
            "message": assessment["reason"],
            "elapsed_ms": round((time.monotonic() - t0) * 1000, 1),
        }

    try:
        if name == "capture_screen":
            result = capture_screen(
                monitor_index=int(params.get("monitor_index", 1)),
                max_width=int(params.get("max_width", 1280)),
                quality=int(params.get("quality", 72)),
                include_base64=bool(params.get("include_base64", True)),
            )
        elif name == "capture_active_window":
            result = capture_active_window(
                max_width=int(params.get("max_width", 1280)),
                quality=int(params.get("quality", 75)),
                include_base64=bool(params.get("include_base64", True)),
            )
        elif name == "get_active_window":
            result = get_active_window()
        elif name == "list_open_windows":
            result = list_open_windows(limit=int(params.get("limit", 30)))
        elif name == "get_ui_tree":
            result = get_ui_tree(
                hwnd=int(params["hwnd"]) if params.get("hwnd") else None,
                max_depth=int(params.get("max_depth", 3)),
                max_elements=int(params.get("max_elements", 60)),
            )
        elif name == "inspect_ui_element":
            result = inspect_ui_element(
                name=str(params.get("name", "")),
                automation_id=str(params.get("automation_id", "")),
                control_type=str(params.get("control_type", "")),
            )
        elif name == "open_application":
            result = open_application(
                str(params.get("app") or params.get("name") or ""),
                path_arg=str(params.get("path", "")),
            )
        elif name == "focus_application":
            result = focus_application(str(params.get("app") or params.get("target") or ""))
        elif name == "close_application":
            result = close_application(
                str(params.get("app") or params.get("target") or ""),
                approved=approved,
            )
        elif name == "switch_window":
            result = switch_window(str(params.get("target") or params.get("app") or ""))
        elif name == "get_application_info":
            result = get_application_info(str(params.get("app") or params.get("name") or ""))
        elif name in {"click", "click_coordinate"}:
            result = click(int(params["x"]), int(params["y"]), button=str(params.get("button", "left")))
        elif name == "double_click":
            result = double_click(int(params["x"]), int(params["y"]))
        elif name == "right_click":
            result = right_click(int(params["x"]), int(params["y"]), approved=approved)
        elif name == "move_cursor":
            result = move_cursor(int(params["x"]), int(params["y"]))
        elif name == "scroll":
            result = scroll(
                amount=int(params.get("amount", -4)),
                x=int(params["x"]) if params.get("x") is not None else None,
                y=int(params["y"]) if params.get("y") is not None else None,
            )
        elif name == "drag_and_drop":
            result = drag_and_drop(
                int(params["start_x"]),
                int(params["start_y"]),
                int(params["end_x"]),
                int(params["end_y"]),
                approved=approved,
            )
        elif name == "click_element":
            result = click_element(
                name=str(params.get("name", "")),
                automation_id=str(params.get("automation_id", "")),
                control_type=str(params.get("control_type", "")),
            )
        elif name == "type_text":
            result = type_text(str(params.get("text", "")), interval=float(params.get("interval", 0.01)))
        elif name == "press_key":
            result = press_key(str(params.get("key", "")))
        elif name == "keyboard_shortcut":
            result = keyboard_shortcut(params.get("keys", []))
        elif name == "key_combination":
            result = key_combination(params.get("keys", []))
        elif name == "maximize_window":
            result = maximize_window(str(params.get("target", "")))
        elif name == "minimize_window":
            result = minimize_window(str(params.get("target", "")))
        elif name == "resize_window":
            result = resize_window(int(params["width"]), int(params["height"]), str(params.get("target", "")))
        elif name == "get_window_bounds":
            result = get_window_bounds(str(params.get("target", "")))
        elif name == "get_vscode_workspace":
            result = get_vscode_workspace()
        elif name == "list_workspace_files":
            result = list_workspace_files(
                str(params.get("path", "")),
                max_entries=int(params.get("max_entries", 100)),
                max_depth=int(params.get("max_depth", 2)),
            )
        elif name == "create_file":
            result = create_file(
                str(params.get("path") or params.get("filename") or ""),
                str(params.get("content", "")),
                approved=approved,
                overwrite=bool(params.get("overwrite", False)),
            )
        elif name == "read_workspace_file":
            result = read_workspace_file(
                str(params.get("path") or params.get("filename") or ""),
                max_chars=int(params.get("max_chars", 8000)),
            )
        else:
            result = {"ok": False, "error": "UNKNOWN_TOOL", "message": f"Unknown tool: {name}"}
    except KeyError as exc:
        result = {"ok": False, "error": "MISSING_ARGUMENT", "message": f"Missing required argument: {exc}"}
    except Exception as exc:
        result = {"ok": False, "error": "TOOL_FAILED", "message": str(exc)[:250]}

    action_status = result.get("action_status")
    if not action_status:
        action_status = "completed" if result.get("ok") else "failed"

    return {
        "tool": name,
        "risk": assessment["risk"],
        "action_status": action_status,
        "elapsed_ms": round((time.monotonic() - t0) * 1000, 1),
        **result,
    }


def build_langchain_computer_tools() -> list[Any]:
    """Exports the core safe computer-use actions as LangChain StructuredTools."""
    from langchain_core.tools import StructuredTool

    def _run(tool_name: str, args: dict[str, Any]) -> str:
        outcome = execute_computer_tool(tool_name, args, approved=False)
        # Never embed large raw screenshot bytes in LangChain text tool outputs
        outcome.pop("image", None)
        return json.dumps(outcome)

    return [
        StructuredTool.from_function(
            name="computer_get_active_window",
            description="Returns the active Windows foreground window title, process name, and bounds.",
            func=lambda: _run("get_active_window", {}),
        ),
        StructuredTool.from_function(
            name="computer_list_open_windows",
            description="Lists visible open Windows desktop windows.",
            func=lambda limit=25: _run("list_open_windows", {"limit": limit}),
        ),
        StructuredTool.from_function(
            name="computer_get_ui_tree",
            description="Reads the Windows UI Automation accessibility tree for the active window (preferred over screenshots).",
            func=lambda max_depth=3, max_elements=60: _run("get_ui_tree", {"max_depth": max_depth, "max_elements": max_elements}),
        ),
        StructuredTool.from_function(
            name="computer_open_application",
            description="Opens an allowlisted application (notepad, vscode, explorer, calculator, chrome, edge, paint).",
            func=lambda app, path="": _run("open_application", {"app": app, "path": path}),
        ),
        StructuredTool.from_function(
            name="computer_focus_application",
            description="Brings an open window matching app/title to the foreground.",
            func=lambda target: _run("focus_application", {"target": target}),
        ),
        StructuredTool.from_function(
            name="computer_click_element",
            description="Clicks a UI Automation element by name/automation_id/control_type.",
            func=lambda name="", automation_id="", control_type="": _run(
                "click_element",
                {"name": name, "automation_id": automation_id, "control_type": control_type},
            ),
        ),
        StructuredTool.from_function(
            name="computer_type_text",
            description="Types short plain text (<=1000 chars) into the focused control.",
            func=lambda text: _run("type_text", {"text": text}),
        ),
        StructuredTool.from_function(
            name="computer_scroll",
            description="Scrolls vertically in the active window (negative=down, positive=up).",
            func=lambda amount=-4: _run("scroll", {"amount": amount}),
        ),
        StructuredTool.from_function(
            name="computer_press_key",
            description="Presses a single validated key identifier (enter, tab, esc, up, down, etc.).",
            func=lambda key: _run("press_key", {"key": key}),
        ),
        StructuredTool.from_function(
            name="computer_get_vscode_workspace",
            description="Identifies the actual currently open VS Code workspace folder path (never guesses Documents/ULTRON).",
            func=lambda: _run("get_vscode_workspace", {}),
        ),
        StructuredTool.from_function(
            name="computer_list_workspace_files",
            description="Lists files and folders inside the active VS Code workspace or an approved directory.",
            func=lambda path="", max_entries=100, max_depth=2: _run(
                "list_workspace_files",
                {"path": path, "max_entries": max_entries, "max_depth": max_depth},
            ),
        ),
        StructuredTool.from_function(
            name="computer_create_file",
            description="Creates a safe text/code file inside ULTRON's allowed workspace (requires approval before writing).",
            func=lambda path, content, overwrite=False: _run(
                "create_file",
                {"path": path, "content": content, "overwrite": overwrite},
            ),
        ),
        StructuredTool.from_function(
            name="computer_read_workspace_file",
            description="Reads a safe text/code file inside ULTRON's allowed workspace.",
            func=lambda path: _run("read_workspace_file", {"path": path}),
        ),
    ]
