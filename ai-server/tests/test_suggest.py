from pathlib import Path
import sys
import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from config import Settings
from llm.ollama_client import OllamaUnavailableError
from main import create_app
from prompt.builder import UNTRUSTED_CLOSE, UNTRUSTED_OPEN, build_suggestion_messages
from session.history import SessionHistoryStore


def make_settings() -> Settings:
    return Settings(
        host="127.0.0.1",
        port=8000,
        backend_url="http://127.0.0.1:3000",
        ollama_url="http://127.0.0.1:11434",
        ollama_model="llama3.2:3b",
        ollama_timeout_ms=5000,
        health_check_timeout_ms=500,
        internal_shared_secret="test-secret",
        audiosocket_host="127.0.0.1",
        audiosocket_port=9092,
        enable_audiosocket=False,
        chat_history_limit=5,
    )


def test_build_suggestion_messages_rejects_sensitive_and_delimits_untrusted():
    ctx = {
        "context": {
            "pageTitle": "Form",
            "fields": [
                {"fieldId": "secret", "type": "text", "label": "OTP", "sensitive": True},
                {
                    "fieldId": "date",
                    "type": "date",
                    "label": "Start Date",
                    "error": "Date must be in the future",
                    "sensitive": False,
                },
            ],
        }
    }

    with pytest.raises(ValueError, match="sensitive"):
        build_suggestion_messages(ctx, "secret", "long_idle")

    with pytest.raises(ValueError, match="Unsupported"):
        build_suggestion_messages(ctx, "date", "unknown_trigger")

    msgs = build_suggestion_messages(ctx, "date", "validation_error")
    assert UNTRUSTED_OPEN in msgs[0]["content"]
    assert UNTRUSTED_CLOSE in msgs[0]["content"]
    assert "Date must be in the future" in msgs[0]["content"]


def test_internal_suggest_returns_hint_and_handles_offline_ollama():
    class FakeLLM:
        def __init__(self, fail=False):
            self.fail = fail

        async def chat(self, _messages):
            if self.fail:
                raise OllamaUnavailableError("Ollama offline")
            return "Choose a future date, such as 2026-12-01."

    async def fake_ctx(_sid: str):
        return {
            "sessionId": "s1",
            "context": {
                "pageTitle": "Form",
                "fields": [
                    {
                        "fieldId": "date",
                        "type": "date",
                        "label": "Start Date",
                        "error": "Must be future",
                        "sensitive": False,
                    }
                ],
            },
        }

    app_ok = create_app(
        settings=make_settings(),
        ollama_client=FakeLLM(fail=False),
        history_store=SessionHistoryStore(max_turns=5),
        context_fetcher=fake_ctx,
        enable_audiosocket=False,
    )
    client_ok = TestClient(app_ok)
    resp = client_ok.post(
        "/internal/suggest",
        headers={"X-Internal-Secret": "test-secret"},
        json={"sessionId": "s1", "fieldId": "date", "trigger": "validation_error"},
    )
    assert resp.status_code == 200
    assert "2026-12-01" in resp.json()["suggestion"]

    app_down = create_app(
        settings=make_settings(),
        ollama_client=FakeLLM(fail=True),
        history_store=SessionHistoryStore(max_turns=5),
        context_fetcher=fake_ctx,
        enable_audiosocket=False,
    )
    client_down = TestClient(app_down)
    resp_down = client_down.post(
        "/internal/suggest",
        headers={"X-Internal-Secret": "test-secret"},
        json={"sessionId": "s1", "fieldId": "date", "trigger": "long_idle"},
    )
    assert resp_down.status_code == 503
