from datetime import datetime, timezone
from typing import Any
import httpx

from config import Settings


def _format_error(exc: Exception) -> str:
    if isinstance(exc, httpx.TimeoutException):
        return "Request timed out"
    return str(exc) or exc.__class__.__name__


async def check_ollama(
    settings: Settings, client: httpx.AsyncClient | None = None
) -> dict[str, Any]:
    timeout_seconds = settings.health_check_timeout_ms / 1000.0
    tags_url = f"{settings.ollama_url}/api/tags"

    try:
        if client is not None:
            response = await client.get(tags_url, timeout=timeout_seconds)
        else:
            async with httpx.AsyncClient(timeout=timeout_seconds) as temp_client:
                response = await temp_client.get(tags_url)

        if response.status_code != 200:
            return {
                "status": "down",
                "url": settings.ollama_url,
                "configuredModel": settings.ollama_model,
                "modelAvailable": False,
                "error": f"HTTP {response.status_code}",
            }

        payload = response.json()
        models = payload.get("models") if isinstance(payload, dict) else []
        if not isinstance(models, list):
            models = []

        model_available = any(
            isinstance(model, dict)
            and (
                model.get("name") == settings.ollama_model
                or model.get("model") == settings.ollama_model
            )
            for model in models
        )

        return {
            "status": "up",
            "url": settings.ollama_url,
            "configuredModel": settings.ollama_model,
            "modelAvailable": model_available,
            "error": None,
        }
    except Exception as exc:
        return {
            "status": "down",
            "url": settings.ollama_url,
            "configuredModel": settings.ollama_model,
            "modelAvailable": False,
            "error": _format_error(exc),
        }


async def get_health_status(
    settings: Settings, client: httpx.AsyncClient | None = None
) -> dict[str, Any]:
    ollama = await check_ollama(settings, client=client)
    overall_status = "ok" if ollama["status"] == "up" else "degraded"

    return {
        "service": "ai-server",
        "status": overall_status,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "dependencies": {
            "aiServer": {"status": "up"},
            "ollama": ollama,
        },
    }
