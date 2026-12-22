from fastapi.testclient import TestClient

from app.main import app


def test_health_reports_service() -> None:
    with TestClient(app) as client:
        response = client.get("/health")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["provider"] == "gnani-prisma-v3"


def test_voice_socket_explains_missing_api_key(monkeypatch) -> None:
    monkeypatch.delenv("GNANI_API_KEY", raising=False)

    with TestClient(app) as client:
        with client.websocket_connect("/api/v1/voice/stream") as websocket:
            event = websocket.receive_json()

    assert event["type"] == "error"
    assert event["code"] == "GNANI_NOT_CONFIGURED"
    assert "backend/.env" in event["message"]
