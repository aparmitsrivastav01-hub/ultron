"""Unit tests for the Phase 1 read-only Live Screen Observer routes."""

from __future__ import annotations

import inspect
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

import app.observer_routes as observer_routes
from app.main import app


def test_observer_routes_status_is_read_only() -> None:
    client = TestClient(app)
    resp = client.get("/api/v1/observer/status")
    assert resp.status_code == 200
    body = resp.json()
    assert body["ok"] is True
    assert body["read_only"] is True
    assert body["persisted"] is False


def test_observer_frame_requires_token(monkeypatch: pytest.MonkeyPatch) -> None:
    client = TestClient(app)

    monkeypatch.delenv("JARVIS_TOOL_TOKEN", raising=False)
    assert client.get("/api/v1/observer/frame").status_code == 503

    monkeypatch.setenv("JARVIS_TOOL_TOKEN", "obs-secret")
    assert (
        client.get(
            "/api/v1/observer/frame",
            headers={"x-jarvis-tool-token": "wrong"},
        ).status_code
        == 401
    )


def test_observer_frame_blocks_sensitive_window(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("JARVIS_TOOL_TOKEN", "obs-secret")
    client = TestClient(app)

    with (
        patch(
            "app.observer_routes.get_active_window",
            return_value={"ok": True, "title": "Windows Security", "process_name": "consent.exe"},
        ),
        patch(
            "app.observer_routes.capture_screen",
            return_value={
                "ok": False,
                "error": "SENSITIVE_WINDOW_BLOCKED",
                "message": "Refused to capture a sensitive security/password window.",
                "persisted": False,
            },
        ),
    ):
        resp = client.get(
            "/api/v1/observer/frame",
            headers={"x-jarvis-tool-token": "obs-secret"},
        )

    assert resp.status_code == 200
    body = resp.json()
    assert body["ok"] is False
    assert body["blocked"] is True
    assert body["persisted"] is False
    assert "image" not in body


def test_observer_module_has_no_input_or_file_write_imports() -> None:
    source = inspect.getsource(observer_routes)
    for forbidden in ("input_control", "pyautogui", "create_file", "open_application", "close_application"):
        assert forbidden not in source
