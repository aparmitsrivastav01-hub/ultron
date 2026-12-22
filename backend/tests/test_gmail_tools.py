import json

from app import gmail_tools


def test_gmail_risk_classification() -> None:
    assert gmail_tools.classify_gmail_risk("gmail_list_emails", {})["risk"] == "read_only"
    assert gmail_tools.classify_gmail_risk("gmail_create_draft", {})["risk"] == "read_only"
    assert gmail_tools.classify_gmail_risk("gmail_send_email", {})["risk"] == "needs_confirmation"
    assert gmail_tools.classify_gmail_risk("gmail_reply_to_email", {})["risk"] == "needs_confirmation"
    assert (
        gmail_tools.classify_gmail_risk("gmail_archive_email", {"message_ids": ["1", "2"]})["risk"]
        == "needs_confirmation"
    )
    assert (
        gmail_tools.classify_gmail_risk("gmail_archive_email", {"message_ids": ["1"]})["risk"]
        == "read_only"
    )


def test_mime_header_injection_sanitized() -> None:
    encoded = gmail_tools.encode_raw_mime(
        to="alice@example.com\r\nBcc: evil@attacker.com",
        subject="Test\r\nX-Bad: 1",
        body="Body text",
    )
    import base64

    padded = encoded + "=" * (-len(encoded) % 4)
    decoded = base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8")
    assert "\r\nBcc: evil@attacker.com" not in decoded
    assert "\r\nX-Bad:" not in decoded
    assert "Body text" in decoded


def test_langchain_gmail_tools_require_approval_for_send() -> None:
    tools = {t.name: t for t in gmail_tools.build_langchain_gmail_tools(lambda: "mock-token")}
    assert "gmail_send_email" in tools
    assert "gmail_search_emails" in tools
    assert "gmail_archive_email" in tools

    unapproved = json.loads(
        tools["gmail_send_email"].invoke(
            {"to": "a@example.com", "subject": "Hi", "body": "Test", "approved": False}
        )
    )
    assert unapproved["ok"] is False
    assert unapproved["error"] == "APPROVAL_REQUIRED"

    bulk = json.loads(
        tools["gmail_archive_email"].invoke({"message_ids": ["m1", "m2"], "approved": False})
    )
    assert bulk["ok"] is False
    assert bulk["error"] == "APPROVAL_REQUIRED"
