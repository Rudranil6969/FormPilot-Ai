import asyncio
from pathlib import Path
import sys
import httpx
import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from config import Settings, load_settings
from health import get_health_status
from main import create_app


def make_settings(**overrides) -> Settings:
    defaults = dict(
        host="127.0.0.1",
        port=8000,
        backend_url="http://127.0.0.1:3000",
        ollama_url="http://127.0.0.1:11434",
        ollama_model="llama3.2:3b",
        ollama_timeout_ms=30000,
        health_check_timeout_ms=500,
        internal_shared_secret="test-secret",
        audiosocket_host="127.0.0.1",
        audiosocket_port=9092,
        chat_history_limit=10,
    )
    defaults.update(overrides)
    return Settings(**defaults)


def test_health_ok_when_ollama_and_model_available():
    async def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/api/tags"
        return httpx.Response(200, json={"models": [{"name": "llama3.2:3b"}]})

    transport = httpx.MockTransport(handler)
    settings = make_settings()

    async def run():
        async with httpx.AsyncClient(transport=transport) as client:
            return await get_health_status(settings, client=client)

    report = asyncio.run(run())
    assert report["service"] == "ai-server"
    assert report["status"] == "ok"
    assert report["dependencies"]["aiServer"]["status"] == "up"
    assert report["dependencies"]["ollama"]["status"] == "up"
    assert report["dependencies"]["ollama"]["modelAvailable"] is True
    assert report["dependencies"]["ollama"]["error"] is None


def test_health_degraded_when_ollama_unreachable():
    async def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("Connection refused", request=request)

    transport = httpx.MockTransport(handler)
    settings = make_settings()

    async def run():
        async with httpx.AsyncClient(transport=transport) as client:
            return await get_health_status(settings, client=client)

    report = asyncio.run(run())
    assert report["status"] == "degraded"
    assert report["dependencies"]["aiServer"]["status"] == "up"
    assert report["dependencies"]["ollama"]["status"] == "down"
    assert report["dependencies"]["ollama"]["modelAvailable"] is False
    assert "Connection refused" in report["dependencies"]["ollama"]["error"]


def test_fastapi_health_endpoint_with_unreachable_ollama():
    settings = make_settings(ollama_url="http://127.0.0.1:59999", health_check_timeout_ms=300)
    app = create_app(settings)
    client = TestClient(app)

    response = client.get("/health")
    assert response.status_code == 200
    payload = response.json()
    assert payload["service"] == "ai-server"
    assert payload["status"] == "degraded"
    assert payload["dependencies"]["ollama"]["status"] == "down"


def test_load_settings_rejects_invalid_port(monkeypatch):
    monkeypatch.setenv("AI_SERVER_PORT", "abc")
    with pytest.raises(ValueError, match="AI_SERVER_PORT"):
        load_settings(load_env_file=False)
