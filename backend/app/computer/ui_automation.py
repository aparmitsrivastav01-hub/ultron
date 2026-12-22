"""Accessibility-first Windows UI Automation using pywinauto (UIA backend)."""

from __future__ import annotations

from typing import Any

from .policy import is_sensitive_window
from .windows_api import get_active_window


def _is_password_element(ctrl: Any) -> bool:
    try:
        props = ctrl.element_info
        control_type = str(getattr(props, "control_type", "") or "").lower()
        name = str(getattr(props, "name", "") or "").lower()
        if "password" in name:
            return True
        if control_type == "edit":
            # UIA IsPasswordPropertyId = 30019
            try:
                val = ctrl.iface_value
                if val is not None and bool(getattr(ctrl.element_info, "is_password", False)):
                    return True
            except Exception:
                pass
    except Exception:
        pass
    return False


def _serialize_element(ctrl: Any) -> dict[str, Any]:
    info = ctrl.element_info
    rect = info.rectangle
    sensitive = _is_password_element(ctrl)
    return {
        "name": (str(info.name or "")[:120]) if not sensitive else "[REDACTED_PASSWORD_FIELD]",
        "control_type": str(info.control_type or ""),
        "automation_id": str(info.automation_id or "")[:80],
        "enabled": bool(getattr(info, "enabled", True)),
        "sensitive": sensitive,
        "bounds": {
            "left": int(rect.left),
            "top": int(rect.top),
            "width": int(max(0, rect.width())),
            "height": int(max(0, rect.height())),
        },
    }


def get_ui_tree(
    *,
    hwnd: int | None = None,
    max_depth: int = 3,
    max_elements: int = 60,
) -> dict[str, Any]:
    """Returns a compact, depth-limited UIA accessibility tree for the active window."""
    from pywinauto import Desktop

    active = get_active_window()
    target_hwnd = hwnd or active.get("hwnd")
    if not target_hwnd:
        return {"ok": False, "error": "NO_ACTIVE_WINDOW", "elements": []}

    if is_sensitive_window(active.get("title", ""), active.get("process_name", "")):
        return {
            "ok": False,
            "error": "SENSITIVE_WINDOW_BLOCKED",
            "message": "Refused to inspect UI tree of a sensitive/password window.",
            "elements": [],
        }

    depth_cap = max(1, min(5, int(max_depth)))
    elem_cap = max(5, min(150, int(max_elements)))
    elements: list[dict[str, Any]] = []

    try:
        win = Desktop(backend="uia").window(handle=int(target_hwnd))
        queue: list[tuple[Any, int]] = [(win, 0)]
        while queue and len(elements) < elem_cap:
            node, depth = queue.pop(0)
            try:
                serialized = _serialize_element(node)
                serialized["depth"] = depth
                if serialized["name"] or serialized["automation_id"] or depth == 0:
                    elements.append(serialized)
                if depth < depth_cap:
                    for child in node.children():
                        if len(queue) + len(elements) >= elem_cap * 2:
                            break
                        queue.append((child, depth + 1))
            except Exception:
                continue
    except Exception as exc:
        return {"ok": False, "error": "UIA_FAILED", "message": str(exc)[:200], "elements": []}

    return {
        "ok": True,
        "window_title": active.get("title", ""),
        "count": len(elements),
        "elements": elements,
    }


def inspect_ui_element(
    *,
    name: str = "",
    automation_id: str = "",
    control_type: str = "",
    hwnd: int | None = None,
) -> dict[str, Any]:
    """Looks up one UIA element on the active window by name/automation_id/control_type."""
    from pywinauto import Desktop

    active = get_active_window()
    target_hwnd = hwnd or active.get("hwnd")
    if not target_hwnd:
        return {"ok": False, "error": "NO_ACTIVE_WINDOW"}
    if is_sensitive_window(active.get("title", ""), active.get("process_name", "")):
        return {"ok": False, "error": "SENSITIVE_WINDOW_BLOCKED"}

    if not name and not automation_id:
        return {"ok": False, "error": "INVALID_SELECTOR", "message": "Provide name or automation_id."}

    try:
        win = Desktop(backend="uia").window(handle=int(target_hwnd))
        kwargs: dict[str, Any] = {}
        if name:
            kwargs["title"] = name
        if automation_id:
            kwargs["auto_id"] = automation_id
        if control_type:
            kwargs["control_type"] = control_type
        ctrl = win.child_window(**kwargs)
        ctrl.wait("exists", timeout=2.0)
        return {"ok": True, "element": _serialize_element(ctrl)}
    except Exception as exc:
        return {"ok": False, "error": "ELEMENT_NOT_FOUND", "message": str(exc)[:200]}


def click_element(
    *,
    name: str = "",
    automation_id: str = "",
    control_type: str = "",
    hwnd: int | None = None,
) -> dict[str, Any]:
    """Clicks a UI Automation control directly via accessibility API before falling back."""
    from pywinauto import Desktop

    active = get_active_window()
    target_hwnd = hwnd or active.get("hwnd")
    if not target_hwnd:
        return {"ok": False, "error": "NO_ACTIVE_WINDOW"}
    if is_sensitive_window(active.get("title", ""), active.get("process_name", "")):
        return {"ok": False, "error": "SENSITIVE_WINDOW_BLOCKED"}
    if not name and not automation_id:
        return {"ok": False, "error": "INVALID_SELECTOR", "message": "Provide name or automation_id."}

    try:
        win = Desktop(backend="uia").window(handle=int(target_hwnd))
        kwargs: dict[str, Any] = {}
        if name:
            kwargs["title"] = name
        if automation_id:
            kwargs["auto_id"] = automation_id
        if control_type:
            kwargs["control_type"] = control_type
        ctrl = win.child_window(**kwargs)
        ctrl.wait("exists enabled", timeout=2.5)
        try:
            ctrl.invoke()
            method = "uia_invoke"
        except Exception:
            ctrl.click_input()
            method = "uia_click_input"
        return {"ok": True, "method": method, "element": _serialize_element(ctrl)}
    except Exception as exc:
        return {"ok": False, "error": "ELEMENT_CLICK_FAILED", "message": str(exc)[:200]}
