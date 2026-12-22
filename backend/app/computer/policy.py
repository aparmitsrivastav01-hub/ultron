"""Security policy, allowlists, risk classification, and budget defaults."""

from __future__ import annotations

import re
from typing import Any, Literal

RiskLevel = Literal["read_only", "reversible", "needs_confirmation", "blocked"]

DEFAULT_MAX_MODEL_CALLS = 10
DEFAULT_MAX_ACTIONS = 10

# Strictly allowlisted desktop applications (name -> executable / aliases).
ALLOWED_APPS: dict[str, dict[str, Any]] = {
    "notepad": {
        "display_name": "Notepad",
        "command": ["notepad.exe"],
        "process_names": ["notepad.exe"],
        "title_hints": ["notepad"],
    },
    "vscode": {
        "display_name": "Visual Studio Code",
        "command": ["code"],
        "process_names": ["code.exe"],
        "title_hints": ["visual studio code"],
    },
    "explorer": {
        "display_name": "File Explorer",
        "command": ["explorer.exe"],
        "process_names": ["explorer.exe"],
        "title_hints": ["file explorer"],
    },
    "calculator": {
        "display_name": "Calculator",
        "command": ["calc.exe"],
        "process_names": ["calculatorapp.exe", "calc.exe"],
        "title_hints": ["calculator"],
    },
    "chrome": {
        "display_name": "Google Chrome",
        "command": ["chrome"],
        "process_names": ["chrome.exe"],
        "title_hints": ["google chrome"],
    },
    "edge": {
        "display_name": "Microsoft Edge",
        "command": ["msedge"],
        "process_names": ["msedge.exe"],
        "title_hints": ["microsoft edge"],
    },
    "paint": {
        "display_name": "Paint",
        "command": ["mspaint.exe"],
        "process_names": ["mspaint.exe"],
        "title_hints": ["paint"],
    },
}

APP_ALIASES: dict[str, str] = {
    "vs code": "vscode",
    "visual studio code": "vscode",
    "code": "vscode",
    "file explorer": "explorer",
    "windows explorer": "explorer",
    "google chrome": "chrome",
    "microsoft edge": "edge",
    "calc": "calculator",
}

# Structured key identifiers allowed for press_key / keyboard_shortcut / key_combination.
ALLOWED_KEYS: set[str] = {
    # Navigation & editing
    "enter", "return", "tab", "space", "backspace", "delete", "esc", "escape",
    "home", "end", "pageup", "pagedown", "up", "down", "left", "right", "insert",
    # Modifiers
    "ctrl", "shift", "alt", "win",
    # Function keys
    *(f"f{i}" for i in range(1, 13)),
    # Alphanumerics & punctuation
    *(chr(c) for c in range(ord("a"), ord("z") + 1)),
    *(str(d) for d in range(10)),
    "-", "=", "[", "]", "\\", ";", "'", ",", ".", "/", "`",
}

# Dangerous combinations that are permanently blocked.
_BLOCKED_COMBOS: set[frozenset[str]] = {
    frozenset({"ctrl", "alt", "delete"}),
    frozenset({"ctrl", "alt", "del"}),
    frozenset({"ctrl", "shift", "esc"}),
    frozenset({"win", "l"}),
    frozenset({"alt", "f4"}),
}

# Windows/dialogs ULTRON must never capture or automate.
_SENSITIVE_WINDOW_RE = re.compile(
    r"(user account control|windows security|credential manager|password|passkey|"
    r"1password|bitwarden|keepass|lastpass|sign in to your microsoft account|"
    r"windows hello|consent\.exe)",
    re.IGNORECASE,
)

# Risk classification per computer tool name.
_READ_ONLY_TOOLS = {
    "capture_screen",
    "capture_active_window",
    "get_active_window",
    "list_open_windows",
    "get_ui_tree",
    "inspect_ui_element",
    "get_application_info",
    "get_window_bounds",
    "get_vscode_workspace",
    "list_workspace_files",
    "read_workspace_file",
}

_REVERSIBLE_TOOLS = {
    "open_application",
    "focus_application",
    "switch_window",
    "maximize_window",
    "minimize_window",
    "resize_window",
    "move_cursor",
    "scroll",
    "click",
    "double_click",
    "click_element",
    "click_coordinate",
    "type_text",
    "press_key",
    "keyboard_shortcut",
    "key_combination",
}

_CONFIRM_TOOLS = {
    "close_application",
    "right_click",
    "drag_and_drop",
    "create_file",
}


def resolve_app_key(name: str) -> str | None:
    cleaned = name.strip().lower()
    if cleaned in ALLOWED_APPS:
        return cleaned
    return APP_ALIASES.get(cleaned)


def normalize_key(key: str) -> str:
    cleaned = key.strip().lower()
    aliases = {
        "control": "ctrl",
        "command": "win",
        "windows": "win",
        "super": "win",
        "del": "delete",
        "pgup": "pageup",
        "pgdn": "pagedown",
        "return": "enter",
        "escape": "esc",
    }
    return aliases.get(cleaned, cleaned)


def validate_key_combo(keys: list[str]) -> tuple[bool, str, list[str]]:
    if not keys:
        return False, "At least one key identifier is required.", []
    normalized = [normalize_key(k) for k in keys]
    for k in normalized:
        if k not in ALLOWED_KEYS:
            return False, f"Unsupported key identifier: {k!r}.", []
    if frozenset(normalized) in _BLOCKED_COMBOS:
        return False, f"Key combination {normalized} is blocked by safety policy.", []
    return True, "", normalized


def is_sensitive_window(title: str, process_name: str = "") -> bool:
    combined = f"{title} {process_name}"
    return bool(_SENSITIVE_WINDOW_RE.search(combined))


def classify_action_risk(tool_name: str, args: dict[str, Any] | None = None) -> dict[str, str]:
    params = args or {}

    if tool_name in _READ_ONLY_TOOLS:
        return {"risk": "read_only", "reason": "Reads desktop state without modifying anything."}

    if tool_name in {"keyboard_shortcut", "key_combination", "press_key"}:
        raw_keys = params.get("keys")
        if isinstance(raw_keys, str):
            keys = [p.strip() for p in raw_keys.split("+") if p.strip()]
        elif isinstance(raw_keys, list):
            keys = [str(k) for k in raw_keys]
        elif isinstance(params.get("key"), str):
            keys = [params["key"]]
        else:
            keys = []
        ok, err, norm = validate_key_combo(keys)
        if not ok:
            return {"risk": "blocked", "reason": err}
        if "ctrl" in norm and "s" in norm:
            return {"risk": "reversible", "reason": "Saves current document."}
        return {"risk": "reversible", "reason": f"Presses validated key(s): {'+'.join(norm)}."}

    if tool_name == "open_application":
        app = str(params.get("app") or params.get("name") or "")
        if not resolve_app_key(app):
            return {
                "risk": "blocked",
                "reason": f"Application {app!r} is not on the ULTRON desktop allowlist.",
            }
        return {"risk": "reversible", "reason": f"Opens allowlisted application {app!r}."}

    if tool_name == "create_file":
        from .workspace_files import resolve_safe_path

        raw_path = str(params.get("path") or params.get("filename") or "")
        ok, target, err = resolve_safe_path(raw_path)
        if not ok or target is None:
            return {"risk": "blocked", "reason": err}
        verb = "Overwrite" if target.exists() else "Create"
        return {
            "risk": "needs_confirmation",
            "reason": f"{verb} local file {target} with the proposed content.",
        }

    if tool_name in _CONFIRM_TOOLS:
        return {
            "risk": "needs_confirmation",
            "reason": f"Action {tool_name!r} can disrupt work or open context menus and requires confirmation.",
        }

    if tool_name in _REVERSIBLE_TOOLS:
        return {"risk": "reversible", "reason": f"Bounded desktop action: {tool_name}."}

    return {"risk": "blocked", "reason": f"Unknown or unsupported computer action: {tool_name!r}."}
