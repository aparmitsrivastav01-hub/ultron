"""Unit tests for lightweight read-only ULTRON HUD metrics route."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import app


def test_hud_metrics_returns_system_and_window_snapshot() -> None:
    client = TestClient(app)
    resp = client.get("/api/v1/hud/metrics")
    assert resp.status_code == 200
    body = resp.json()
    assert body["ok"] is True
    assert isinstance(body["cpu_percent"], (int, float))
    assert 0 <= body["ram"]["percent"] <= 100
    assert body["ram"]["total_gb"] > 0
    assert isinstance(body["network"]["connected"], bool)
    assert "active_window" in body
    assert body["gpu"] is None or isinstance(body["gpu"], dict)
    assert body["battery"] is None or isinstance(body["battery"]["percent"], (int, float))
