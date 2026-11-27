from typing import Any
import httpx


class BackendContextError(Exception):
    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.status_code = status_code


async def fetch_session_context(
    backend_url: str,
    internal_secret: str,
    session_id: str,
    timeout_ms: int = 3000,
    client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    url = f"{backend_url.rstrip('/')}/api/sessions/{session_id}/context"
    headers = {"X-Internal-Secret": internal_secret}
    timeout = timeout_ms / 1000.0

    try:
        if client is not None:
            resp = await client.get(url, headers=headers, timeout=timeout)
        else:
            async with httpx.AsyncClient(timeout=timeout) as temp_client:
                resp = await temp_client.get(url, headers=headers)
    except httpx.TimeoutException as exc:
        raise BackendContextError("Timed out reading session context from backend", 504) from exc
    except httpx.HTTPError as exc:
        raise BackendContextError("Unable to reach backend for session context", 502) from exc

    if resp.status_code == 404:
        raise BackendContextError("Session not found or expired", 404)
    if resp.status_code == 401:
        raise BackendContextError("Backend rejected internal secret", 502)
    if resp.status_code >= 400:
        raise BackendContextError(f"Backend returned HTTP {resp.status_code}", 502)

    return resp.json()


async def fetch_call_context(
    backend_url: str,
    internal_secret: str,
    call_uuid: str,
    timeout_ms: int = 3000,
    client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    url = f"{backend_url.rstrip('/')}/api/phone/calls/{call_uuid}"
    headers = {"X-Internal-Secret": internal_secret}
    timeout = timeout_ms / 1000.0

    try:
        if client is not None:
            resp = await client.get(url, headers=headers, timeout=timeout)
        else:
            async with httpx.AsyncClient(timeout=timeout) as temp_client:
                resp = await temp_client.get(url, headers=headers)
    except httpx.TimeoutException as exc:
        raise BackendContextError("Timed out resolving phone call session", 504) from exc
    except httpx.HTTPError as exc:
        raise BackendContextError("Unable to reach backend for phone call lookup", 502) from exc

    if resp.status_code == 404:
        raise BackendContextError("Call UUID is not paired with an active session", 404)
    if resp.status_code == 401:
        raise BackendContextError("Backend rejected internal secret", 502)
    if resp.status_code >= 400:
        raise BackendContextError(f"Backend returned HTTP {resp.status_code}", 502)

    return resp.json()
