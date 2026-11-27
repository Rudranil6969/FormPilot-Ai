from collections.abc import AsyncIterator
import json
from typing import Any
import httpx


class OllamaError(Exception):
    """Base user-friendly error for Ollama interactions."""


class OllamaUnavailableError(OllamaError):
    pass


class OllamaTimeoutError(OllamaError):
    pass


class OllamaModelError(OllamaError):
    pass


class OllamaClient:
    def __init__(
        self,
        base_url: str,
        model: str,
        timeout_ms: int = 30000,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.timeout_seconds = timeout_ms / 1000.0
        self._external_client = client

    def _build_payload(self, messages: list[dict[str, str]], stream: bool) -> dict[str, Any]:
        return {
            "model": self.model,
            "messages": messages,
            "stream": stream,
        }

    async def stream_chat(self, messages: list[dict[str, str]]) -> AsyncIterator[str]:
        url = f"{self.base_url}/api/chat"
        payload = self._build_payload(messages, stream=True)

        try:
            if self._external_client is not None:
                async for token in self._stream_with_client(self._external_client, url, payload):
                    yield token
            else:
                async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
                    async for token in self._stream_with_client(client, url, payload):
                        yield token
        except OllamaError:
            raise
        except httpx.TimeoutException as exc:
            raise OllamaTimeoutError(
                "The local LLM took too long to respond. Please try again."
            ) from exc
        except httpx.ConnectError as exc:
            raise OllamaUnavailableError(
                "Local LLM (Ollama) is not reachable. Start Ollama on localhost and try again."
            ) from exc
        except httpx.HTTPError as exc:
            raise OllamaError(f"Failed to communicate with Ollama: {exc}") from exc

    async def _stream_with_client(
        self, client: httpx.AsyncClient, url: str, payload: dict[str, Any]
    ) -> AsyncIterator[str]:
        async with client.stream("POST", url, json=payload, timeout=self.timeout_seconds) as resp:
            if resp.status_code == 404:
                raise OllamaModelError(
                    f"Model '{self.model}' was not found in Ollama. Run: ollama pull {self.model}"
                )
            if resp.status_code >= 400:
                detail = (await resp.aread()).decode("utf-8", errors="replace")[:200]
                raise OllamaError(f"Ollama returned HTTP {resp.status_code}: {detail}")

            async for line in resp.aiter_lines():
                stripped = line.strip()
                if not stripped:
                    continue
                try:
                    chunk = json.loads(stripped)
                except json.JSONDecodeError:
                    continue

                if isinstance(chunk, dict) and chunk.get("error"):
                    raise OllamaError(str(chunk["error"]))

                msg = chunk.get("message") if isinstance(chunk, dict) else None
                content = msg.get("content") if isinstance(msg, dict) else None
                if isinstance(content, str) and content:
                    yield content

                if isinstance(chunk, dict) and chunk.get("done") is True:
                    break

    async def chat(self, messages: list[dict[str, str]]) -> str:
        parts: list[str] = []
        async for token in self.stream_chat(messages):
            parts.append(token)
        return "".join(parts)
