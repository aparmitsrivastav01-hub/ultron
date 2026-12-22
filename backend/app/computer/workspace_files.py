"""Safe, allowlisted workspace discovery, file listing, reading & creation for ULTRON."""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlparse

MAX_FILE_BYTES = 65_536

_ALLOWED_EXTENSIONS = {
    ".py", ".txt", ".md", ".json", ".csv",
    ".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs",
    ".html", ".css", ".yml", ".yaml", ".toml", ".sql", ".ini", ".cfg",
}

_BLOCKED_NAME_RE = re.compile(
    r"(^\.env($|\.)|id_rsa|id_ed25519|client_secret|credential|password|passkey|"
    r"\.pem$|\.key$|\.pfx$|\.p12$|\.kdbx$)",
    re.IGNORECASE,
)

_IGNORED_DIRS = {
    ".git",
    "node_modules",
    ".venv",
    "venv",
    "__pycache__",
    ".next",
    ".pytest_cache",
    "dist",
    "target",
}


def explicit_workspace_env() -> Path | None:
    configured = os.getenv("ULTRON_FILE_WORKSPACE", "").strip()
    if not configured:
        return None
    return Path(configured).expanduser().resolve()


def default_workspace_dir() -> Path:
    """Returns explicit ULTRON_FILE_WORKSPACE or detected active VS Code workspace path.

    Note: callers that must fail when no workspace is detected should use
    `get_vscode_workspace()` or `resolve_safe_path()` directly.
    """
    env_dir = explicit_workspace_env()
    if env_dir is not None:
        return env_dir
    ws = get_vscode_workspace()
    if ws.get("ok") and ws.get("workspace_root"):
        return Path(str(ws["workspace_root"])).resolve()
    return (Path.home() / "Documents").resolve()


def allowed_file_roots() -> list[Path]:
    roots = [
        (Path.home() / "Documents").resolve(),
        (Path.home() / "Desktop").resolve(),
    ]
    env_dir = explicit_workspace_env()
    if env_dir is not None:
        roots.insert(0, env_dir)
    unique: list[Path] = []
    for root in roots:
        if root not in unique:
            unique.append(root)
    return unique


def _is_within_allowed_roots(target: Path) -> bool:
    return any(target == root or root in target.parents for root in allowed_file_roots())


def _file_uri_to_path(uri: str) -> Path | None:
    if not isinstance(uri, str) or not uri.lower().startswith("file://"):
        return None
    parsed = urlparse(uri)
    raw = unquote(parsed.path or "")
    # Windows file:///c:/... arrives with a leading slash before drive letter
    if re.match(r"^/[A-Za-z]:/", raw):
        raw = raw[1:]
    try:
        p = Path(raw).resolve()
        return p
    except Exception:
        return None


def _collect_vscode_known_folders() -> list[Path]:
    storage = Path.home() / "AppData" / "Roaming" / "Code" / "User" / "globalStorage" / "storage.json"
    if not storage.exists():
        return []
    try:
        data = json.loads(storage.read_text(encoding="utf-8", errors="replace"))
    except Exception:
        return []

    uris: list[str] = []
    windows_state = data.get("windowsState") or {}
    last_win = windows_state.get("lastActiveWindow") or {}
    if isinstance(last_win.get("folder"), str):
        uris.append(last_win["folder"])
    for win in windows_state.get("openedWindows") or []:
        if isinstance(win, dict) and isinstance(win.get("folder"), str):
            uris.append(win["folder"])
    backup = data.get("backupWorkspaces") or {}
    for entry in backup.get("folders") or []:
        if isinstance(entry, dict) and isinstance(entry.get("folderUri"), str):
            uris.append(entry["folderUri"])
    profile_ws = (data.get("profileAssociations") or {}).get("workspaces") or {}
    if isinstance(profile_ws, dict):
        uris.extend(k for k in profile_ws.keys() if isinstance(k, str))

    folders: list[Path] = []
    for uri in uris:
        path = _file_uri_to_path(uri)
        if path is not None and path.exists() and path.is_dir() and path not in folders:
            folders.append(path)
    return folders


def _extract_vscode_folder_hint(window_title: str) -> str:
    """Extracts the folder/workspace name from a VS Code window title."""
    parts = [p.strip() for p in (window_title or "").split(" - ") if p.strip()]
    if len(parts) < 2:
        return ""
    if "visual studio code" in parts[-1].lower():
        parts = parts[:-1]
    if not parts:
        return ""
    # In VS Code: "<file> - <folder> - Visual Studio Code" or "<folder> - Visual Studio Code"
    return parts[-1].lstrip("●• ").strip()


def get_vscode_workspace() -> dict[str, Any]:
    """Identifies the actual currently open VS Code workspace folder.

    Never silently defaults to Documents/ULTRON. Returns a clear error if VS Code
    is not open, if the folder cannot be resolved uniquely, or if it sits outside
    approved workspace roots.
    """
    from .windows_api import get_active_window, list_open_windows

    active = get_active_window()
    open_wins = list_open_windows(limit=60).get("windows", [])
    vscode_wins = [
        w for w in open_wins if (w.get("process_name") or "").lower() == "code.exe"
    ]

    if not vscode_wins:
        return {
            "ok": False,
            "action_status": "failed",
            "error": "VSCODE_NOT_OPEN",
            "message": "No open Visual Studio Code window was detected.",
        }

    # Prefer the foreground VS Code window if one is active.
    chosen = (
        active
        if (active.get("process_name") or "").lower() == "code.exe"
        else vscode_wins[0]
    )
    title = str(chosen.get("title") or "")
    hint = _extract_vscode_folder_hint(title)
    if not hint:
        return {
            "ok": False,
            "action_status": "failed",
            "error": "WORKSPACE_UNRESOLVED",
            "window_title": title,
            "message": f"Could not extract a workspace folder name from VS Code title: {title!r}.",
        }

    known = _collect_vscode_known_folders()
    matches = [p for p in known if p.name.lower() == hint.lower()]

    if not matches:
        return {
            "ok": False,
            "action_status": "failed",
            "error": "WORKSPACE_PATH_NOT_FOUND",
            "window_title": title,
            "workspace_hint": hint,
            "message": (
                f"Detected VS Code window title hint {hint!r}, but no matching folder path "
                "was found in VS Code storage.json."
            ),
        }

    workspace = matches[0].resolve()
    if not _is_within_allowed_roots(workspace):
        allowed_list = ", ".join(str(r) for r in allowed_file_roots())
        return {
            "ok": False,
            "action_status": "blocked",
            "error": "WORKSPACE_OUTSIDE_APPROVED_ROOTS",
            "window_title": title,
            "workspace_root": str(workspace),
            "message": f"Open VS Code workspace {workspace} is outside approved roots ({allowed_list}).",
        }

    return {
        "ok": True,
        "action_status": "completed",
        "workspace_root": str(workspace),
        "workspace_name": workspace.name,
        "window_title": title,
        "is_active_window": (active.get("hwnd") == chosen.get("hwnd")),
    }


def _resolve_workspace_root_for_operation(raw_path: str) -> tuple[bool, Path | None, str, str]:
    """Resolves a target path without ever silently falling back to Documents/ULTRON."""
    cleaned = (raw_path or "").strip()
    if "\x00" in cleaned:
        return False, None, "PATH_BLOCKED", "Invalid character in file path."

    candidate_input = Path(cleaned).expanduser() if cleaned else None
    if candidate_input is not None and candidate_input.is_absolute():
        target = candidate_input.resolve()
        if not _is_within_allowed_roots(target):
            allowed_list = ", ".join(str(r) for r in allowed_file_roots())
            return (
                False,
                None,
                "PATH_BLOCKED",
                f"Path {target} is outside approved workspace roots ({allowed_list}).",
            )
        return True, target, "", ""

    # Relative path: prefer explicit ULTRON_FILE_WORKSPACE (used by tests/config),
    # otherwise require the real currently open VS Code workspace.
    base = explicit_workspace_env()
    if base is None:
        ws = get_vscode_workspace()
        if not ws.get("ok") or not ws.get("workspace_root"):
            return (
                False,
                None,
                str(ws.get("error") or "WORKSPACE_UNRESOLVED"),
                str(
                    ws.get("message")
                    or "No active VS Code workspace detected. Provide an explicit absolute path inside approved roots."
                ),
            )
        base = Path(str(ws["workspace_root"])).resolve()

    target = (base / candidate_input).resolve() if candidate_input else base
    if not _is_within_allowed_roots(target):
        allowed_list = ", ".join(str(r) for r in allowed_file_roots())
        return (
            False,
            None,
            "PATH_BLOCKED",
            f"Resolved path {target} is outside approved workspace roots ({allowed_list}).",
        )
    return True, target, "", ""


def resolve_safe_path(raw_path: str) -> tuple[bool, Path | None, str]:
    """Resolves a file path strictly within approved roots, rejecting secrets/unsafe extensions."""
    cleaned = (raw_path or "").strip()
    if not cleaned:
        return False, None, "A file path or filename is required."

    ok, target, _err_code, err = _resolve_workspace_root_for_operation(cleaned)
    if not ok or target is None:
        return False, None, err

    if _BLOCKED_NAME_RE.search(target.name):
        return False, None, f"Refused to access sensitive filename {target.name!r}."

    suffix = target.suffix.lower()
    if suffix not in _ALLOWED_EXTENSIONS:
        return (
            False,
            None,
            f"Extension {suffix or '(none)'!r} is not allowed. Allowed: {', '.join(sorted(_ALLOWED_EXTENSIONS))}.",
        )

    return True, target, ""


def list_workspace_files(
    path: str = "",
    *,
    max_entries: int = 100,
    max_depth: int = 2,
) -> dict[str, Any]:
    """Lists files and folders inside the active VS Code workspace or an approved directory."""
    ok, target_dir, err_code, err = _resolve_workspace_root_for_operation(path)
    if not ok or target_dir is None:
        return {
            "ok": False,
            "action_status": "blocked" if err_code in {"PATH_BLOCKED", "WORKSPACE_OUTSIDE_APPROVED_ROOTS"} else "failed",
            "error": err_code or "WORKSPACE_UNRESOLVED",
            "message": err,
        }

    if not target_dir.exists() or not target_dir.is_dir():
        return {
            "ok": False,
            "action_status": "failed",
            "error": "DIRECTORY_NOT_FOUND",
            "path": str(target_dir),
            "message": f"Directory not found: {target_dir}",
        }

    limit = max(1, min(300, int(max_entries)))
    depth_cap = max(1, min(4, int(max_depth)))
    entries: list[dict[str, Any]] = []
    truncated = False

    def walk(current: Path, depth: int) -> None:
        nonlocal truncated
        if truncated or depth > depth_cap:
            return
        try:
            children = sorted(current.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower()))
        except Exception:
            return
        for child in children:
            if len(entries) >= limit:
                truncated = True
                return
            if child.name in _IGNORED_DIRS or _BLOCKED_NAME_RE.search(child.name):
                continue
            rel = str(child.relative_to(target_dir))
            if child.is_dir():
                entries.append({"name": rel, "path": str(child), "kind": "dir"})
                if depth < depth_cap:
                    walk(child, depth + 1)
            elif child.is_file():
                try:
                    size = child.stat().st_size
                except Exception:
                    size = None
                entries.append({"name": rel, "path": str(child), "kind": "file", "size": size})

    walk(target_dir, 1)
    return {
        "ok": True,
        "action_status": "completed",
        "workspace_root": str(target_dir),
        "count": len(entries),
        "truncated": truncated,
        "entries": entries,
    }


def create_file(path: str, content: str, *, approved: bool = False, overwrite: bool = False) -> dict[str, Any]:
    """Creates (or overwrites with explicit flag) an allowlisted text file after approval."""
    ok, target, err = resolve_safe_path(path)
    if not ok or target is None:
        return {
            "ok": False,
            "action_status": "blocked",
            "error": "PATH_BLOCKED",
            "message": err,
        }

    text = str(content)
    encoded = text.encode("utf-8")
    if len(encoded) > MAX_FILE_BYTES:
        return {
            "ok": False,
            "action_status": "blocked",
            "error": "FILE_TOO_LARGE",
            "message": f"Content exceeds {MAX_FILE_BYTES} byte limit.",
        }

    existed = target.exists()
    if existed and not overwrite:
        return {
            "ok": False,
            "action_status": "failed",
            "error": "FILE_EXISTS",
            "path": str(target),
            "message": f"File already exists at {target}. Set overwrite=true with approval to replace it.",
        }

    if not approved:
        return {
            "ok": False,
            "action_status": "approval_required",
            "error": "APPROVAL_REQUIRED",
            "path": str(target),
            "overwrite": existed,
            "message": f"Creating {target} requires explicit owner approval.",
        }

    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(encoded)
        verified_bytes = target.read_bytes()
    except Exception as exc:
        return {
            "ok": False,
            "action_status": "failed",
            "error": "WRITE_FAILED",
            "path": str(target),
            "message": str(exc)[:220],
        }

    return {
        "ok": True,
        "action_status": "completed",
        "path": str(target),
        "filename": target.name,
        "bytes_written": len(verified_bytes),
        "exists": target.exists(),
        "verified": verified_bytes == encoded,
        "overwrote": existed,
    }


def read_workspace_file(path: str, max_chars: int = 8000) -> dict[str, Any]:
    """Reads a bounded allowlisted text file inside workspace roots."""
    ok, target, err = resolve_safe_path(path)
    if not ok or target is None:
        return {
            "ok": False,
            "action_status": "blocked",
            "error": "PATH_BLOCKED",
            "message": err,
        }
    if not target.exists() or not target.is_file():
        return {
            "ok": False,
            "action_status": "failed",
            "error": "FILE_NOT_FOUND",
            "path": str(target),
            "message": f"File not found: {target}",
        }
    try:
        raw = target.read_text(encoding="utf-8", errors="replace")
    except Exception as exc:
        return {
            "ok": False,
            "action_status": "failed",
            "error": "READ_FAILED",
            "path": str(target),
            "message": str(exc)[:220],
        }
    limit = max(100, min(MAX_FILE_BYTES, int(max_chars)))
    return {
        "ok": True,
        "action_status": "completed",
        "path": str(target),
        "content": raw[:limit],
        "truncated": len(raw) > limit,
        "bytes": len(raw.encode("utf-8")),
    }
