"""Mouse and keyboard control (PyAutoGUI fallback with strict coordinate & key safety)."""

from __future__ import annotations

from typing import Any

from .policy import is_sensitive_window, validate_key_combo
from .screen import validate_coordinates
from .windows_api import get_active_window


def _guard_active_window() -> dict[str, Any] | None:
    active = get_active_window()
    if is_sensitive_window(active.get("title", ""), active.get("process_name", "")):
        return {
            "ok": False,
            "error": "SENSITIVE_WINDOW_BLOCKED",
            "message": "Refused to send input to a sensitive security/password window.",
        }
    return None


def _pyautogui():
    import pyautogui

    pyautogui.FAILSAFE = True
    pyautogui.PAUSE = 0.05
    return pyautogui


def get_cursor_position() -> tuple[int, int]:
    pag = _pyautogui()
    pos = pag.position()
    return int(pos.x), int(pos.y)


def move_cursor(x: int, y: int) -> dict[str, Any]:
    blocked = _guard_active_window()
    if blocked:
        return blocked
    ok, err = validate_coordinates(int(x), int(y))
    if not ok:
        return {"ok": False, "error": "OUT_OF_BOUNDS", "message": err}
    pag = _pyautogui()
    pag.moveTo(int(x), int(y), duration=0.18)
    return {"ok": True, "x": int(x), "y": int(y)}


def click(x: int, y: int, button: str = "left") -> dict[str, Any]:
    blocked = _guard_active_window()
    if blocked:
        return blocked
    ok, err = validate_coordinates(int(x), int(y))
    if not ok:
        return {"ok": False, "error": "OUT_OF_BOUNDS", "message": err}
    btn = button.lower() if button.lower() in {"left", "middle", "right"} else "left"
    pag = _pyautogui()
    pag.click(int(x), int(y), button=btn)
    return {"ok": True, "x": int(x), "y": int(y), "button": btn}


def double_click(x: int, y: int) -> dict[str, Any]:
    blocked = _guard_active_window()
    if blocked:
        return blocked
    ok, err = validate_coordinates(int(x), int(y))
    if not ok:
        return {"ok": False, "error": "OUT_OF_BOUNDS", "message": err}
    pag = _pyautogui()
    pag.doubleClick(int(x), int(y))
    return {"ok": True, "x": int(x), "y": int(y)}


def right_click(x: int, y: int, approved: bool = False) -> dict[str, Any]:
    if not approved:
        return {"ok": False, "error": "APPROVAL_REQUIRED", "message": "Right-click requires approval."}
    return click(x, y, button="right")


def scroll(amount: int = -4, x: int | None = None, y: int | None = None) -> dict[str, Any]:
    """Scrolls vertically (negative = down, positive = up)."""
    blocked = _guard_active_window()
    if blocked:
        return blocked
    clamped = max(-20, min(20, int(amount)))
    pag = _pyautogui()
    if x is not None and y is not None:
        ok, err = validate_coordinates(int(x), int(y))
        if not ok:
            return {"ok": False, "error": "OUT_OF_BOUNDS", "message": err}
        pag.scroll(clamped * 120, x=int(x), y=int(y))
    else:
        pag.scroll(clamped * 120)
    return {"ok": True, "amount": clamped, "direction": "down" if clamped < 0 else "up"}


def drag_and_drop(
    start_x: int,
    start_y: int,
    end_x: int,
    end_y: int,
    approved: bool = False,
) -> dict[str, Any]:
    if not approved:
        return {"ok": False, "error": "APPROVAL_REQUIRED", "message": "Drag-and-drop requires approval."}
    blocked = _guard_active_window()
    if blocked:
        return blocked
    for px, py in ((start_x, start_y), (end_x, end_y)):
        ok, err = validate_coordinates(int(px), int(py))
        if not ok:
            return {"ok": False, "error": "OUT_OF_BOUNDS", "message": err}
    pag = _pyautogui()
    pag.moveTo(int(start_x), int(start_y), duration=0.1)
    pag.dragTo(int(end_x), int(end_y), duration=0.35, button="left")
    return {"ok": True, "from": [int(start_x), int(start_y)], "to": [int(end_x), int(end_y)]}


def type_text(text: str, interval: float = 0.01) -> dict[str, Any]:
    """Types bounded plain text into the active control."""
    blocked = _guard_active_window()
    if blocked:
        return blocked
    if not isinstance(text, str) or not text:
        return {"ok": False, "error": "INVALID_TEXT", "message": "Non-empty text is required."}
    if len(text) > 1000:
        return {"ok": False, "error": "TEXT_TOO_LONG", "message": "Text exceeds 1,000-character safety limit."}
    pag = _pyautogui()
    pag.write(text, interval=max(0.0, min(0.05, float(interval))))
    return {"ok": True, "typed_chars": len(text)}


def press_key(key: str) -> dict[str, Any]:
    blocked = _guard_active_window()
    if blocked:
        return blocked
    ok, err, norm = validate_key_combo([key])
    if not ok:
        return {"ok": False, "error": "KEY_BLOCKED", "message": err}
    pag = _pyautogui()
    pag.press(norm[0])
    return {"ok": True, "key": norm[0]}


def keyboard_shortcut(keys: list[str] | str) -> dict[str, Any]:
    blocked = _guard_active_window()
    if blocked:
        return blocked
    parts = [p.strip() for p in keys.split("+") if p.strip()] if isinstance(keys, str) else list(keys)
    ok, err, norm = validate_key_combo(parts)
    if not ok:
        return {"ok": False, "error": "KEY_BLOCKED", "message": err}
    pag = _pyautogui()
    pag.hotkey(*norm)
    return {"ok": True, "keys": norm}


def key_combination(keys: list[str] | str) -> dict[str, Any]:
    return keyboard_shortcut(keys)
