"""Native Windows window management & allowlisted application launcher."""

from __future__ import annotations

import shutil
import subprocess
import time
from pathlib import Path
from typing import Any

from .policy import ALLOWED_APPS, is_sensitive_window, resolve_app_key


def _window_info(hwnd: int) -> dict[str, Any]:
    import psutil
    import win32gui
    import win32process

    title = win32gui.GetWindowText(hwnd) or ""
    left, top, right, bottom = win32gui.GetWindowRect(hwnd)
    _, pid = win32process.GetWindowThreadProcessId(hwnd)
    process_name = ""
    exe_path = ""
    try:
        proc = psutil.Process(pid)
        process_name = proc.name()
        exe_path = proc.exe()
    except Exception:
        pass
    return {
        "hwnd": int(hwnd),
        "title": title,
        "pid": int(pid),
        "process_name": process_name,
        "executable": exe_path,
        "bounds": {
            "left": int(left),
            "top": int(top),
            "right": int(right),
            "bottom": int(bottom),
            "width": int(max(0, right - left)),
            "height": int(max(0, bottom - top)),
        },
        "visible": bool(win32gui.IsWindowVisible(hwnd)),
        "minimized": bool(win32gui.IsIconic(hwnd)),
        "sensitive": is_sensitive_window(title, process_name),
    }


def get_active_window() -> dict[str, Any]:
    import win32gui

    hwnd = win32gui.GetForegroundWindow()
    if not hwnd:
        return {"ok": False, "error": "NO_ACTIVE_WINDOW", "title": ""}
    info = _window_info(hwnd)
    return {"ok": True, **info}


def list_open_windows(limit: int = 30) -> dict[str, Any]:
    import win32gui

    windows: list[dict[str, Any]] = []

    def enum_cb(hwnd: int, _extra: Any) -> bool:
        if not win32gui.IsWindowVisible(hwnd):
            return True
        title = win32gui.GetWindowText(hwnd) or ""
        if not title.strip():
            return True
        info = _window_info(hwnd)
        if info["bounds"]["width"] == 0 or info["bounds"]["height"] == 0:
            return True
        windows.append(info)
        return len(windows) < max(1, min(100, limit))

    win32gui.EnumWindows(enum_cb, None)
    return {"ok": True, "count": len(windows), "windows": windows}


def _find_window(query: str) -> dict[str, Any] | None:
    needle = query.strip().lower()
    if not needle:
        return None
    listing = list_open_windows(limit=80)
    app_key = resolve_app_key(needle)
    hints = ALLOWED_APPS[app_key]["title_hints"] if app_key else [needle]
    procs = ALLOWED_APPS[app_key]["process_names"] if app_key else []

    for win in listing["windows"]:
        title_l = win["title"].lower()
        proc_l = win["process_name"].lower()
        if any(p == proc_l for p in procs) or any(h in title_l for h in hints):
            return win
    return None


def get_window_bounds(target: str = "") -> dict[str, Any]:
    win = _find_window(target) if target.strip() else get_active_window()
    if not win or not win.get("bounds"):
        return {"ok": False, "error": "WINDOW_NOT_FOUND", "message": f"Window not found: {target!r}"}
    return {"ok": True, "title": win["title"], "bounds": win["bounds"]}


def get_application_info(app: str) -> dict[str, Any]:
    app_key = resolve_app_key(app)
    spec = ALLOWED_APPS.get(app_key) if app_key else None
    running = _find_window(app)
    return {
        "ok": True,
        "query": app,
        "allowlisted": spec is not None,
        "display_name": spec["display_name"] if spec else app,
        "running": running is not None,
        "window": running,
    }


_KNOWN_WINDOWS_PATHS: dict[str, list[Path]] = {
    "code": [
        Path.home() / "AppData" / "Local" / "Programs" / "Microsoft VS Code" / "Code.exe",
        Path("C:/Program Files/Microsoft VS Code/Code.exe"),
    ],
    "msedge": [
        Path("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"),
        Path("C:/Program Files/Microsoft/Edge/Application/msedge.exe"),
    ],
    "chrome": [
        Path("C:/Program Files/Google/Chrome/Application/chrome.exe"),
        Path("C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"),
        Path.home() / "AppData" / "Local" / "Google" / "Chrome" / "Application" / "chrome.exe",
    ],
    "notepad.exe": [
        Path("C:/Windows/System32/notepad.exe"),
    ],
    "calc.exe": [
        Path("C:/Windows/System32/calc.exe"),
    ],
    "explorer.exe": [
        Path("C:/Windows/explorer.exe"),
    ],
    "mspaint.exe": [
        Path("C:/Windows/System32/mspaint.exe"),
    ],
}


def _resolve_command(command: list[str]) -> list[str]:
    exe = command[0]
    found = shutil.which(exe)
    if found:
        return [found, *command[1:]]
    for candidate in _KNOWN_WINDOWS_PATHS.get(exe.lower(), []):
        if candidate.exists():
            return [str(candidate), *command[1:]]
    return command


def _wait_for_visible_window(app_key: str, timeout: float = 4.5) -> dict[str, Any] | None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        win = _find_window(app_key)
        if win:
            return win
        time.sleep(0.3)
    return None


def open_application(app: str, path_arg: str = "") -> dict[str, Any]:
    """Opens strictly allowlisted applications using argument lists (never shell=True).

    Avoids duplicate launches when a visible window already exists (unless a
    specific path argument was requested), waits for the window to appear, and
    returns strict action-state metadata so the caller never misreports status.
    """
    app_key = resolve_app_key(app)
    if not app_key:
        return {
            "ok": False,
            "action_status": "blocked",
            "launched": False,
            "window_found": False,
            "focused": False,
            "error": "APP_NOT_ALLOWED",
            "message": f"Application {app!r} is not on the allowlist. Allowed: {', '.join(sorted(ALLOWED_APPS))}.",
        }

    spec = ALLOWED_APPS[app_key]
    cleaned_path = path_arg.strip()

    # Deduplicate launch if a visible window is already open (ignores hidden Startup Boost processes)
    if not cleaned_path:
        existing = _find_window(app_key)
        if existing:
            focus_res = focus_application(app_key)
            focused = bool(focus_res.get("ok"))
            return {
                "ok": True,
                "action_status": "completed",
                "app": app_key,
                "display_name": spec["display_name"],
                "already_running": True,
                "launched": False,
                "window_found": True,
                "focused": focused,
                "window": focus_res.get("window") or existing,
            }

    cmd = _resolve_command(list(spec["command"]))
    if cleaned_path:
        target = Path(cleaned_path).expanduser()
        if not target.exists():
            return {
                "ok": False,
                "action_status": "failed",
                "launched": False,
                "window_found": False,
                "focused": False,
                "error": "PATH_NOT_FOUND",
                "message": f"Path does not exist: {target}",
            }
        cmd.append(str(target))

    try:
        proc = subprocess.Popen(cmd, close_fds=True)  # noqa: S603 - allowlisted cmd list, shell=False
    except FileNotFoundError:
        return {
            "ok": False,
            "action_status": "failed",
            "launched": False,
            "window_found": False,
            "focused": False,
            "error": "APP_NOT_INSTALLED",
            "message": f"{spec['display_name']} executable not found.",
        }
    except Exception as exc:
        return {
            "ok": False,
            "action_status": "failed",
            "launched": False,
            "window_found": False,
            "focused": False,
            "error": "LAUNCH_FAILED",
            "message": str(exc)[:200],
        }

    win = _wait_for_visible_window(app_key, timeout=4.5)
    if not win:
        return {
            "ok": False,
            "action_status": "started_unverified",
            "app": app_key,
            "display_name": spec["display_name"],
            "already_running": False,
            "launched": True,
            "spawned_pid": int(proc.pid),
            "window_found": False,
            "focused": False,
            "error": "WINDOW_NOT_VERIFIED",
            "message": (
                f"{spec['display_name']} process was launched (PID {proc.pid}), "
                "but no visible window was verified within 4.5 seconds."
            ),
        }

    focus_res = focus_application(app_key)
    focused = bool(focus_res.get("ok"))
    return {
        "ok": True,
        "action_status": "completed",
        "app": app_key,
        "display_name": spec["display_name"],
        "already_running": False,
        "launched": True,
        "spawned_pid": int(proc.pid),
        "window_found": True,
        "focused": focused,
        "window": focus_res.get("window") or win,
    }


def focus_application(target: str) -> dict[str, Any]:
    import ctypes

    import win32api
    import win32con
    import win32gui
    import win32process

    win = _find_window(target)
    if not win:
        return {"ok": False, "error": "WINDOW_NOT_FOUND", "message": f"No open window matched {target!r}."}
    if win.get("sensitive"):
        return {"ok": False, "error": "SENSITIVE_WINDOW_BLOCKED", "message": "Refused to focus sensitive window."}

    hwnd = int(win["hwnd"])
    try:
        if win32gui.IsIconic(hwnd):
            win32gui.ShowWindow(hwnd, win32con.SW_RESTORE)
        else:
            win32gui.ShowWindow(hwnd, win32con.SW_SHOW)

        fg_hwnd = win32gui.GetForegroundWindow()
        if fg_hwnd != hwnd:
            fg_tid, _ = win32process.GetWindowThreadProcessId(fg_hwnd) if fg_hwnd else (0, 0)
            target_tid, _ = win32process.GetWindowThreadProcessId(hwnd)
            cur_tid = win32api.GetCurrentThreadId()
            attached_fg = False
            attached_target = False
            try:
                if fg_tid and fg_tid != cur_tid:
                    win32process.AttachThreadInput(cur_tid, fg_tid, True)
                    attached_fg = True
                if target_tid and target_tid != cur_tid:
                    win32process.AttachThreadInput(cur_tid, target_tid, True)
                    attached_target = True
                win32gui.BringWindowToTop(hwnd)
                win32gui.SetForegroundWindow(hwnd)
            except Exception:
                # Fallback: send a harmless Alt tap to unlock SetForegroundWindow
                ctypes.windll.user32.keybd_event(0x12, 0, 0, 0)
                ctypes.windll.user32.keybd_event(0x12, 0, 2, 0)
                win32gui.SetForegroundWindow(hwnd)
            finally:
                if attached_target:
                    win32process.AttachThreadInput(cur_tid, target_tid, False)
                if attached_fg:
                    win32process.AttachThreadInput(cur_tid, fg_tid, False)

        time.sleep(0.15)
        if win32gui.GetForegroundWindow() != hwnd:
            return {
                "ok": False,
                "error": "FOCUS_FAILED",
                "message": f"Windows prevented focusing {win['title']!r}.",
                "window": _window_info(hwnd),
            }
    except Exception as exc:
        return {"ok": False, "error": "FOCUS_FAILED", "message": str(exc)[:200]}
    return {"ok": True, "window": _window_info(hwnd)}


def switch_window(target: str) -> dict[str, Any]:
    return focus_application(target)


def close_application(target: str, approved: bool = False) -> dict[str, Any]:
    import win32con
    import win32gui

    if not approved:
        return {
            "ok": False,
            "error": "APPROVAL_REQUIRED",
            "message": f"Closing {target!r} requires explicit owner approval.",
        }
    win = _find_window(target)
    if not win:
        return {"ok": False, "error": "WINDOW_NOT_FOUND", "message": f"No open window matched {target!r}."}
    win32gui.PostMessage(int(win["hwnd"]), win32con.WM_CLOSE, 0, 0)
    return {"ok": True, "closed": win["title"]}


def maximize_window(target: str = "") -> dict[str, Any]:
    import win32con
    import win32gui

    win = _find_window(target) if target.strip() else get_active_window()
    if not win or not win.get("hwnd"):
        return {"ok": False, "error": "WINDOW_NOT_FOUND", "message": "Target window not found."}
    hwnd = int(win["hwnd"])
    win32gui.ShowWindow(hwnd, win32con.SW_MAXIMIZE)
    return {"ok": True, "window": _window_info(hwnd)}


def minimize_window(target: str = "") -> dict[str, Any]:
    import win32con
    import win32gui

    win = _find_window(target) if target.strip() else get_active_window()
    if not win or not win.get("hwnd"):
        return {"ok": False, "error": "WINDOW_NOT_FOUND", "message": "Target window not found."}
    hwnd = int(win["hwnd"])
    win32gui.ShowWindow(hwnd, win32con.SW_MINIMIZE)
    return {"ok": True, "title": win["title"], "minimized": True}


def resize_window(width: int, height: int, target: str = "") -> dict[str, Any]:
    import win32con
    import win32gui

    w = max(240, int(width))
    h = max(180, int(height))
    win = _find_window(target) if target.strip() else get_active_window()
    if not win or not win.get("hwnd"):
        return {"ok": False, "error": "WINDOW_NOT_FOUND", "message": "Target window not found."}
    hwnd = int(win["hwnd"])
    bounds = win["bounds"]
    win32gui.ShowWindow(hwnd, win32con.SW_RESTORE)
    win32gui.SetWindowPos(hwnd, 0, bounds["left"], bounds["top"], w, h, win32con.SWP_NOZORDER)
    return {"ok": True, "window": _window_info(hwnd)}
