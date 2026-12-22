from fastapi.testclient import TestClient

from app import tools as tools_module
from app.main import app


def test_classify_risk_allows_search_and_fetch() -> None:
    assert tools_module.classify_risk("tinyfish_search", {"query": "x"})["risk"] == "read_only"
    assert (
        tools_module.classify_risk("tinyfish_fetch", {"urls": ["https://example.com"]})["risk"]
        == "read_only"
    )


def test_classify_risk_allows_a_read_only_agent_goal() -> None:
    assessment = tools_module.classify_risk(
        "tinyfish_web_automation",
        {"url": "https://example.com", "goal": "Extract the pricing table from the page"},
    )
    assert assessment["risk"] == "read_only"


def test_classify_risk_requires_approval_for_a_mutating_goal() -> None:
    goals = [
        "Send a message to the seller",
        "Delete the saved addresses",
        "Buy the first item in the cart",
        "Publish the draft article",
    ]
    for goal in goals:
        assessment = tools_module.classify_risk(
            "tinyfish_web_automation",
            {"url": "https://example.com", "goal": goal},
        )
        assert assessment["risk"] == "needs_confirmation"
        assert assessment["reason"]


def test_classify_risk_requires_approval_when_the_goal_is_ambiguous() -> None:
    assessment = tools_module.classify_risk(
        "tinyfish_web_automation",
        {"url": "https://example.com", "goal": "deal with the account page"},
    )
    assert assessment["risk"] == "needs_confirmation"


def test_execute_tool_reports_a_missing_api_key(monkeypatch) -> None:
    monkeypatch.delenv("TINYFISH_API_KEY", raising=False)

    outcome = tools_module.execute_tool("tinyfish_search", {"query": "anything"})

    assert outcome["ok"] is False
    assert outcome["error"] == "TINYFISH_NOT_CONFIGURED"
    assert outcome["sources"] == []


def test_execute_tool_refuses_an_unapproved_agent_goal(monkeypatch) -> None:
    monkeypatch.setenv("TINYFISH_API_KEY", "test-key")

    outcome = tools_module.execute_tool(
        "tinyfish_web_automation",
        {"url": "https://example.com", "goal": "Send a message to the seller"},
        approved=False,
    )

    assert outcome["ok"] is False
    assert outcome["error"] == "APPROVAL_REQUIRED"


def test_execute_tool_mocks_a_langchain_tool(monkeypatch) -> None:
    monkeypatch.setenv("TINYFISH_API_KEY", "test-key")

    class FakeSearch:
        def invoke(self, args):  # noqa: ANN001 - the tool takes a dict
            assert args["query"] == "anything"
            return (
                '{"results": [{"title": "Example", "url": "https://example.com/a", '
                '"snippet": "Something"}]}'
            )

    monkeypatch.setattr(
        tools_module, "_build_tools", lambda: {"tinyfish_search": FakeSearch()}
    )

    outcome = tools_module.execute_tool("tinyfish_search", {"query": "anything"})

    assert outcome["ok"] is True
    assert outcome["sources"] == [{"title": "Example", "url": "https://example.com/a"}]
    assert "test-key" not in str(outcome)


def test_execute_tool_handles_a_provider_error(monkeypatch) -> None:
    monkeypatch.setenv("TINYFISH_API_KEY", "test-key")

    class FailingSearch:
        def invoke(self, args):  # noqa: ANN001
            raise RuntimeError("TinyFish is rate limiting requests right now.")

    monkeypatch.setattr(
        tools_module, "_build_tools", lambda: {"tinyfish_search": FailingSearch()}
    )

    outcome = tools_module.execute_tool("tinyfish_search", {"query": "anything"})

    assert outcome["ok"] is False
    assert outcome["error"] == "TOOL_FAILED"
    assert "rate limiting" in outcome["message"]


def test_execute_tool_rejects_an_unknown_tool(monkeypatch) -> None:
    monkeypatch.setenv("TINYFISH_API_KEY", "test-key")
    monkeypatch.setattr(tools_module, "_build_tools", lambda: {})

    outcome = tools_module.execute_tool("shell_exec", {"command": "rm -rf /"})

    assert outcome["ok"] is False
    assert outcome["error"] == "UNKNOWN_TOOL"


def test_tool_endpoint_requires_the_shared_token(monkeypatch) -> None:
    monkeypatch.setenv("JARVIS_TOOL_TOKEN", "secret-token")
    monkeypatch.delenv("TINYFISH_API_KEY", raising=False)

    with TestClient(app) as client:
        missing = client.post(
            "/api/v1/tools/execute",
            json={"tool": "tinyfish_search", "args": {"query": "x"}},
        )
        allowed = client.post(
            "/api/v1/tools/execute",
            json={"tool": "tinyfish_search", "args": {"query": "x"}},
            headers={"X-Jarvis-Tool-Token": "secret-token"},
        )

    assert missing.status_code == 401
    assert allowed.status_code == 200
    assert allowed.json()["outcome"]["error"] == "TINYFISH_NOT_CONFIGURED"


def test_tool_endpoint_rejects_an_unknown_tool(monkeypatch) -> None:
    monkeypatch.setenv("JARVIS_TOOL_TOKEN", "secret-token")

    with TestClient(app) as client:
        response = client.post(
            "/api/v1/tools/execute",
            json={"tool": "shell_exec", "args": {}},
            headers={"X-Jarvis-Tool-Token": "secret-token"},
        )

    assert response.status_code == 400


def test_tool_endpoint_is_closed_without_a_token(monkeypatch) -> None:
    monkeypatch.delenv("JARVIS_TOOL_TOKEN", raising=False)

    with TestClient(app) as client:
        response = client.post(
            "/api/v1/tools/execute",
            json={"tool": "tinyfish_search", "args": {"query": "x"}},
        )

    assert response.status_code == 503


def test_health_reports_the_tool_state(monkeypatch) -> None:
    monkeypatch.delenv("TINYFISH_API_KEY", raising=False)

    with TestClient(app) as client:
        body = client.get("/health").json()

    assert body["status"] == "ok"
    assert body["tools"]["tinyfish"] is False
    assert "tinyfish_search" in body["tools"]["configured"]
