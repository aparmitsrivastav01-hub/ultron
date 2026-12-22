"""Unit tests for ULTRON Phase 1 & Phase 2 Windows computer-use agent."""

from __future__ import annotations

import threading
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.computer.agent import ComputerAction, StepUsage, run_computer_task
from app.computer.policy import (
    classify_action_risk,
    is_sensitive_window,
    resolve_app_key,
    validate_key_combo,
)
from app.computer.screen import capture_screen, validate_coordinates
from app.computer.tools import (
    COMPUTER_TOOL_NAMES,
    build_langchain_computer_tools,
    execute_computer_tool,
)
from app.main import app


# ── Policy tests ──────────────────────────────────────────────────────────


def test_resolve_app_key_allowlist_and_aliases() -> None:
    assert resolve_app_key("notepad") == "notepad"
    assert resolve_app_key("VS Code") == "vscode"
    assert resolve_app_key("Visual Studio Code") == "vscode"
    assert resolve_app_key("calc") == "calculator"
    assert resolve_app_key("powershell") is None
    assert resolve_app_key("cmd.exe") is None
    assert resolve_app_key("regedit") is None


def test_validate_key_combo_blocks_dangerous_and_unknown_keys() -> None:
    ok, err, norm = validate_key_combo(["ctrl", "c"])
    assert ok is True
    assert err == ""
    assert norm == ["ctrl", "c"]

    for blocked in (
        ["ctrl", "alt", "delete"],
        ["ctrl", "alt", "del"],
        ["ctrl", "shift", "esc"],
        ["win", "l"],
        ["alt", "f4"],
    ):
        ok, err, _ = validate_key_combo(blocked)
        assert ok is False, f"expected {blocked} to be blocked"
        assert "blocked" in err.lower()

    ok, err, _ = validate_key_combo(["rm -rf /"])
    assert ok is False
    assert "unsupported" in err.lower()


def test_is_sensitive_window_detection() -> None:
    assert is_sensitive_window("User Account Control", "consent.exe") is True
    assert is_sensitive_window("Windows Security") is True
    assert is_sensitive_window("Credential Manager") is True
    assert is_sensitive_window("1Password - Vault") is True
    assert is_sensitive_window("Untitled - Notepad", "notepad.exe") is False


def test_classify_action_risk_levels() -> None:
    assert classify_action_risk("get_active_window")["risk"] == "read_only"
    assert classify_action_risk("capture_screen")["risk"] == "read_only"
    assert classify_action_risk("open_application", {"app": "notepad"})["risk"] == "reversible"
    assert classify_action_risk("open_application", {"app": "powershell"})["risk"] == "blocked"
    assert classify_action_risk("close_application", {"app": "notepad"})["risk"] == "needs_confirmation"
    assert classify_action_risk("right_click", {"x": 10, "y": 10})["risk"] == "needs_confirmation"
    assert classify_action_risk("drag_and_drop", {})["risk"] == "needs_confirmation"
    assert classify_action_risk("keyboard_shortcut", {"keys": ["alt", "f4"]})["risk"] == "blocked"
    assert classify_action_risk("run_shell", {"cmd": "dir"})["risk"] == "blocked"


# ── Screen coordinate & sensitivity tests ─────────────────────────────────


def test_validate_coordinates_bounds() -> None:
    fake_bounds = {"left": 0, "top": 0, "width": 1920, "height": 1200, "primary_width": 1920, "primary_height": 1200}
    with patch("app.computer.screen.get_screen_dimensions", return_value=fake_bounds):
        assert validate_coordinates(0, 0) == (True, "")
        assert validate_coordinates(1919, 1199) == (True, "")
        ok_x, msg_x = validate_coordinates(1920, 100)
        assert ok_x is False and "X coordinate" in msg_x
        ok_y, msg_y = validate_coordinates(100, -5)
        assert ok_y is False and "Y coordinate" in msg_y


def test_capture_screen_refuses_sensitive_window() -> None:
    with patch(
        "app.computer.windows_api.get_active_window",
        return_value={"ok": True, "title": "Windows Security", "process_name": "consent.exe"},
    ):
        res = capture_screen(include_base64=True)
        assert res["ok"] is False
        assert res["error"] == "SENSITIVE_WINDOW_BLOCKED"
        assert res["persisted"] is False
        assert "image" not in res


# ── Tool registry & LangChain export tests ────────────────────────────────


def test_execute_computer_tool_requires_approval_for_confirm_tools() -> None:
    for tool_name, args in (
        ("close_application", {"app": "notepad"}),
        ("right_click", {"x": 100, "y": 100}),
        ("drag_and_drop", {"start_x": 10, "start_y": 10, "end_x": 50, "end_y": 50}),
    ):
        res = execute_computer_tool(tool_name, args, approved=False)
        assert res["ok"] is False
        assert res["error"] == "APPROVAL_REQUIRED"
        assert res["risk"] == "needs_confirmation"


def test_execute_computer_tool_blocks_unknown_and_unlisted_app() -> None:
    res = execute_computer_tool("exec_shell", {"cmd": "whoami"})
    assert res["ok"] is False
    assert res["error"] == "ACTION_BLOCKED"

    res2 = execute_computer_tool("open_application", {"app": "cmd"})
    assert res2["ok"] is False
    assert res2["error"] == "ACTION_BLOCKED"


def test_build_langchain_computer_tools() -> None:
    lc_tools = build_langchain_computer_tools()
    assert len(lc_tools) == 13
    names = {t.name for t in lc_tools}
    assert "computer_get_active_window" in names
    assert "computer_open_application" in names
    assert "computer_type_text" in names
    assert "computer_scroll" in names
    assert "computer_get_vscode_workspace" in names
    assert "computer_list_workspace_files" in names
    assert "computer_create_file" in names
    assert "computer_read_workspace_file" in names
    assert len(COMPUTER_TOOL_NAMES) == 31


def test_workspace_discovery_and_no_silent_default(tmp_path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("ULTRON_FILE_WORKSPACE", raising=False)

    # No VS Code open -> clear error, never defaults to Documents/ULTRON
    with patch("app.computer.windows_api.list_open_windows", return_value={"ok": True, "windows": []}):
        ws = execute_computer_tool("get_vscode_workspace", {})
        assert ws["ok"] is False
        assert ws["error"] == "VSCODE_NOT_OPEN"

        listed = execute_computer_tool("list_workspace_files", {})
        assert listed["ok"] is False
        assert listed["error"] == "VSCODE_NOT_OPEN"

        create_res = execute_computer_tool("create_file", {"path": "main.py", "content": "print(1)\n"}, approved=True)
        assert create_res["ok"] is False
        assert create_res["action_status"] == "blocked"

    # Matching VS Code folder outside approved roots -> blocked
    outside = tmp_path / "external_proj"
    outside.mkdir()
    with (
        patch(
            "app.computer.windows_api.list_open_windows",
            return_value={"ok": True, "windows": [{"hwnd": 1, "title": "external_proj - Visual Studio Code", "process_name": "Code.exe"}]},
        ),
        patch("app.computer.windows_api.get_active_window", return_value={"ok": True, "hwnd": 1, "title": "external_proj - Visual Studio Code", "process_name": "Code.exe"}),
        patch("app.computer.workspace_files._collect_vscode_known_folders", return_value=[outside]),
    ):
        ws_out = execute_computer_tool("get_vscode_workspace", {})
        assert ws_out["ok"] is False
        assert ws_out["error"] == "WORKSPACE_OUTSIDE_APPROVED_ROOTS"


def test_list_workspace_files_filters_ignored_and_secrets(tmp_path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ULTRON_FILE_WORKSPACE", str(tmp_path))
    (tmp_path / "main.py").write_text("print(1)\n", encoding="utf-8")
    (tmp_path / ".env").write_text("SECRET=1\n", encoding="utf-8")
    (tmp_path / "node_modules").mkdir()
    (tmp_path / "node_modules" / "pkg.js").write_text("", encoding="utf-8")
    sub = tmp_path / "mini_expense_tracker"
    sub.mkdir()
    (sub / "README.md").write_text("# App\n", encoding="utf-8")

    res = execute_computer_tool("list_workspace_files", {"max_depth": 2})
    assert res["ok"] is True
    names = [e["name"] for e in res["entries"]]
    assert "main.py" in names
    assert "mini_expense_tracker" in names
    assert ".env" not in names
    assert not any("node_modules" in n for n in names)


def test_create_file_policy_and_execution(tmp_path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ULTRON_FILE_WORKSPACE", str(tmp_path))

    # Traversal / blocked extension / secret filename must be blocked
    for bad_path in (
        "C:/Windows/System32/evil.py",
        ".env",
        "dropper.exe",
        "script.ps1",
    ):
        res = execute_computer_tool("create_file", {"path": bad_path, "content": "x"}, approved=True)
        assert res["ok"] is False
        assert res["action_status"] == "blocked", f"expected {bad_path} blocked"

    # Valid Python file requires approval first
    unapproved = execute_computer_tool("create_file", {"path": "sum.py", "content": "print(1 + 2)\n"}, approved=False)
    assert unapproved["ok"] is False
    assert unapproved["error"] == "APPROVAL_REQUIRED"
    assert unapproved["action_status"] == "approval_required"
    assert not (tmp_path / "sum.py").exists()

    # Approved write succeeds and verifies bytes
    approved_res = execute_computer_tool("create_file", {"path": "sum.py", "content": "print(1 + 2)\n"}, approved=True)
    assert approved_res["ok"] is True
    assert approved_res["action_status"] == "completed"
    assert approved_res["verified"] is True
    assert (tmp_path / "sum.py").read_text(encoding="utf-8") == "print(1 + 2)\n"

    # Read back works without approval
    read_res = execute_computer_tool("read_workspace_file", {"path": "sum.py"})
    assert read_res["ok"] is True
    assert "print(1 + 2)" in read_res["content"]


def test_open_application_deduplicates_visible_window() -> None:
    fake_win = {"hwnd": 42, "title": "Microsoft Edge", "process_name": "msedge.exe", "bounds": {"left": 0, "top": 0, "width": 800, "height": 600}}
    with (
        patch("app.computer.windows_api._find_window", return_value=fake_win),
        patch("app.computer.windows_api.focus_application", return_value={"ok": True, "window": fake_win}),
        patch("app.computer.windows_api.subprocess.Popen") as popen_mock,
    ):
        res = execute_computer_tool("open_application", {"app": "edge"})

    assert res["ok"] is True
    assert res["action_status"] == "completed"
    assert res["already_running"] is True
    assert res["launched"] is False
    popen_mock.assert_not_called()


def test_open_application_reports_started_unverified_when_window_slow() -> None:
    class FakeProc:
        pid = 9999

    with (
        patch("app.computer.windows_api._find_window", return_value=None),
        patch("app.computer.windows_api._wait_for_visible_window", return_value=None),
        patch("app.computer.windows_api.subprocess.Popen", return_value=FakeProc()),
    ):
        res = execute_computer_tool("open_application", {"app": "edge"})

    assert res["ok"] is False
    assert res["action_status"] == "started_unverified"
    assert res["launched"] is True
    assert res["spawned_pid"] == 9999
    assert res["window_found"] is False


# ── Pydantic ComputerAction & Agent loop tests ────────────────────────────


def test_computer_action_rejects_unsupported_action() -> None:
    with pytest.raises(ValidationError):
        ComputerAction(
            action_type="run_powershell",  # type: ignore[arg-type]
            target_or_args={},
            reason="Try shell",
            expected_result="Shell runs",
            risk="reversible",
        )


def _mock_obs_patches():
    return (
        patch("app.computer.agent.get_active_window", return_value={"ok": True, "title": "Notepad", "process_name": "notepad.exe"}),
        patch("app.computer.agent.list_open_windows", return_value={"ok": True, "windows": [{"title": "Notepad"}]}),
        patch("app.computer.agent.get_ui_tree", return_value={"ok": True, "elements": [{"name": "Text Editor"}]}),
        patch("app.computer.agent.get_cursor_position", return_value=(500, 500)),
    )


def test_run_computer_task_completes_and_accumulates_usage() -> None:
    calls = 0

    def planner(objective, obs, history, screenshot_b64):
        nonlocal calls
        calls += 1
        assert screenshot_b64 is None
        if calls == 1:
            return (
                ComputerAction(
                    action_type="scroll",
                    target_or_args={"amount": -3},
                    reason="Scroll down active window",
                    expected_result="Content moves down",
                    risk="reversible",
                ),
                StepUsage(step=1, model="alibaba/qwen3.5-flash", prompt_tokens=100, completion_tokens=30, total_tokens=130, cost=0.0002),
            )
        return (
            ComputerAction(
                action_type="report_completion",
                target_or_args={"summary": "Scrolled down."},
                reason="Objective complete",
                expected_result="Done",
                risk="read_only",
            ),
            StepUsage(step=2, model="alibaba/qwen3.5-flash", prompt_tokens=120, completion_tokens=20, total_tokens=140, cost=0.00025),
        )

    p1, p2, p3, p4 = _mock_obs_patches()
    with (
        p1,
        p2,
        p3,
        p4,
        patch("app.computer.agent.execute_computer_tool", return_value={"ok": True, "elapsed_ms": 12.0}) as exec_mock,
    ):
        result = run_computer_task("Scroll down", planner_fn=planner)

    assert result.ok is True
    assert result.status == "completed"
    assert result.summary == "Scrolled down."
    assert result.model_calls == 2
    assert result.actions_executed == 1
    assert result.total_prompt_tokens == 220
    assert result.total_completion_tokens == 50
    assert result.total_tokens == 270
    assert result.estimated_cost == pytest.approx(0.00045)
    assert result.sent_screenshot_to_cloud is False
    exec_mock.assert_called_once_with("scroll", {"amount": -3}, approved=False)


def test_run_computer_task_cancelled_immediately() -> None:
    ev = threading.Event()
    ev.set()
    result = run_computer_task(
        "Open Notepad",
        cancel_event=ev,
        planner_fn=lambda *a, **kw: pytest.fail("planner must not be called after cancel"),
    )
    assert result.ok is False
    assert result.status == "cancelled"
    assert result.model_calls == 0
    assert result.actions_executed == 0


def test_run_computer_task_enforces_model_call_budget() -> None:
    def planner(objective, obs, history, screenshot_b64):
        return (
            ComputerAction(
                action_type="scroll",
                target_or_args={"amount": -1},
                reason="Keep scrolling",
                expected_result="Moves down",
                risk="reversible",
            ),
            StepUsage(step=1, model="alibaba/qwen3.5-flash", total_tokens=50),
        )

    p1, p2, p3, p4 = _mock_obs_patches()
    with (
        p1,
        p2,
        p3,
        p4,
        patch("app.computer.agent.execute_computer_tool", return_value={"ok": True, "elapsed_ms": 5.0}),
    ):
        result = run_computer_task("Scroll forever", max_model_calls=2, max_actions=5, planner_fn=planner)

    assert result.ok is False
    assert result.status == "budget_reached"
    assert result.model_calls == 2


def test_run_computer_task_pauses_on_manual_cursor_takeover() -> None:
    cursor_positions = iter([(500, 500), (500, 500), (900, 900)])

    def planner(objective, obs, history, screenshot_b64):
        return (
            ComputerAction(
                action_type="scroll",
                target_or_args={"amount": -2},
                reason="Scroll",
                expected_result="Scrolled",
                risk="reversible",
            ),
            StepUsage(step=1, model="alibaba/qwen3.5-flash", total_tokens=40),
        )

    p1, p2, p3, _ = _mock_obs_patches()
    with (
        p1,
        p2,
        p3,
        patch("app.computer.agent.get_cursor_position", side_effect=lambda: next(cursor_positions)),
        patch("app.computer.agent.execute_computer_tool", return_value={"ok": True, "elapsed_ms": 5.0}),
    ):
        result = run_computer_task("Scroll twice", planner_fn=planner)

    assert result.ok is False
    assert result.status == "paused_user_takeover"
    assert result.actions_executed == 1


def test_run_computer_task_blocks_screenshot_when_sharing_disabled() -> None:
    seen_images: list[str | None] = []

    def planner(objective, obs, history, screenshot_b64):
        seen_images.append(screenshot_b64)
        if len(seen_images) == 1:
            return (
                ComputerAction(
                    action_type="capture_screen",
                    target_or_args={},
                    reason="Need visual context",
                    expected_result="Screenshot returned",
                    risk="read_only",
                ),
                StepUsage(step=1, model="alibaba/qwen3.5-flash", total_tokens=30),
            )
        assert "disabled" in (history[-1].get("error") or "").lower()
        return (
            ComputerAction(
                action_type="report_completion",
                target_or_args={"summary": "Could not capture because screen sharing is off."},
                reason="Done",
                expected_result="Done",
                risk="read_only",
            ),
            StepUsage(step=2, model="alibaba/qwen3.5-flash", total_tokens=30),
        )

    p1, p2, p3, p4 = _mock_obs_patches()
    with p1, p2, p3, p4, patch("app.computer.agent.capture_screen") as cap_mock:
        result = run_computer_task("Explain screen", screen_sharing_enabled=False, planner_fn=planner)

    assert result.ok is True
    assert result.sent_screenshot_to_cloud is False
    assert all(img is None for img in seen_images)
    cap_mock.assert_not_called()


def test_run_computer_task_stops_for_confirmation() -> None:
    def planner(objective, obs, history, screenshot_b64):
        return (
            ComputerAction(
                action_type="request_confirmation",
                target_or_args={"action": "close_application"},
                reason="About to close Notepad.",
                expected_result="User confirms",
                risk="needs_confirmation",
            ),
            StepUsage(step=1, model="alibaba/qwen3.5-flash", total_tokens=35),
        )

    p1, p2, p3, p4 = _mock_obs_patches()
    with p1, p2, p3, p4:
        result = run_computer_task("Close Notepad", planner_fn=planner)

    assert result.ok is False
    assert result.status == "awaiting_confirmation"
    assert result.pending_action is not None
    assert result.pending_action.action_type == "request_confirmation"


# ── FastAPI route auth & validation tests ─────────────────────────────────


def test_computer_routes_status_and_token_protection(monkeypatch: pytest.MonkeyPatch) -> None:
    client = TestClient(app)

    status = client.get("/api/v1/computer/status")
    assert status.status_code == 200
    body = status.json()
    assert body["ok"] is True
    assert len(body["tools"]) == 31

    monkeypatch.delenv("JARVIS_TOOL_TOKEN", raising=False)
    for method, path, payload in (
        ("GET", "/api/v1/computer/observe", None),
        ("POST", "/api/v1/computer/action", {"tool": "get_active_window"}),
        ("POST", "/api/v1/computer/run", {"objective": "Check screen"}),
        ("POST", "/api/v1/computer/stop", None),
    ):
        resp = client.request(method, path, json=payload)
        assert resp.status_code == 503, f"{method} {path} expected 503, got {resp.status_code}"

    monkeypatch.setenv("JARVIS_TOOL_TOKEN", "test-secret-token")
    wrong = client.post(
        "/api/v1/computer/action",
        json={"tool": "get_active_window"},
        headers={"x-jarvis-tool-token": "wrong"},
    )
    assert wrong.status_code == 401

    unknown = client.post(
        "/api/v1/computer/action",
        json={"tool": "exec_shell"},
        headers={"x-jarvis-tool-token": "test-secret-token"},
    )
    assert unknown.status_code == 400

    stop = client.post(
        "/api/v1/computer/stop",
        headers={"x-jarvis-tool-token": "test-secret-token"},
    )
    assert stop.status_code == 200
    assert stop.json()["stopping"] is True
