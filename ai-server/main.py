from collections.abc import Awaitable, Callable
from contextlib import asynccontextmanager
import json
import secrets
from typing import Any
from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from config import Settings, load_settings
from health import get_health_status
from llm.ollama_client import OllamaClient, OllamaError
from prompt.builder import build_chat_messages, build_suggestion_messages
from session.context_client import BackendContextError, fetch_session_context
from session.history import SessionHistoryStore
from speech.audiosocket import AudioSocketServer


class ChatRequest(BaseModel):
    sessionId: str = Field(min_length=1, max_length=128)
    message: str = Field(min_length=1, max_length=2000)


class SuggestRequest(BaseModel):
    sessionId: str = Field(min_length=1, max_length=128)
    fieldId: str = Field(min_length=1, max_length=128)
    trigger: str = Field(pattern="^(validation_error|long_idle|repeated_edits)$")


def _ndjson_line(payload: dict[str, Any]) -> str:
    return json.dumps(payload, ensure_ascii=False) + "\n"


def _verify_internal_secret(configured: str, provided: str | None) -> None:
    if not configured:
        raise HTTPException(status_code=503, detail="Internal shared secret is not configured")
    if not provided or not secrets.compare_digest(configured, provided):
        raise HTTPException(status_code=401, detail="Invalid internal secret")


def create_app(
    settings: Settings | None = None,
    ollama_client: OllamaClient | None = None,
    history_store: SessionHistoryStore | None = None,
    context_fetcher: Callable[[str], Awaitable[dict[str, Any]]] | None = None,
    enable_audiosocket: bool | None = None,
) -> FastAPI:
    active_settings = settings or load_settings()
    llm = ollama_client or OllamaClient(
        base_url=active_settings.ollama_url,
        model=active_settings.ollama_model,
        timeout_ms=active_settings.ollama_timeout_ms,
    )
    history = history_store or SessionHistoryStore(max_turns=active_settings.chat_history_limit)
    should_run_audiosocket = (
        active_settings.enable_audiosocket
        if enable_audiosocket is None
        else enable_audiosocket
    )
    audiosocket_server = (
        AudioSocketServer(
            settings=active_settings,
            ollama_client=llm,
            history_store=history,
            context_fetcher=context_fetcher,
        )
        if should_run_audiosocket
        else None
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        if audiosocket_server is not None:
            await audiosocket_server.start()
        try:
            yield
        finally:
            if audiosocket_server is not None:
                await audiosocket_server.stop()

    async def get_context(session_id: str) -> dict[str, Any]:
        if context_fetcher is not None:
            return await context_fetcher(session_id)
        return await fetch_session_context(
            backend_url=active_settings.backend_url,
            internal_secret=active_settings.internal_shared_secret,
            session_id=session_id,
        )

    api = FastAPI(title="FormPilot-AI Server", version="0.1.0", lifespan=lifespan)
    api.state.history_store = history
    api.state.ollama_client = llm
    api.state.audiosocket_server = audiosocket_server

    @api.get("/health")
    async def health():
        return await get_health_status(active_settings)

    @api.post("/internal/chat")
    async def internal_chat(
        body: ChatRequest,
        x_internal_secret: str | None = Header(default=None),
    ):
        _verify_internal_secret(active_settings.internal_shared_secret, x_internal_secret)

        user_message = body.message.strip()
        if not user_message:
            raise HTTPException(status_code=400, detail="Message cannot be empty")

        try:
            context_payload = await get_context(body.sessionId)
        except BackendContextError as exc:
            raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

        prior_messages = history.get_messages(body.sessionId)
        prompt_messages = build_chat_messages(context_payload, prior_messages, user_message)

        async def stream_events():
            chunks: list[str] = []
            try:
                async for token in llm.stream_chat(prompt_messages):
                    chunks.append(token)
                    yield _ndjson_line({"type": "token", "text": token})
                full_reply = "".join(chunks).strip()
                if full_reply:
                    history.append_turn(body.sessionId, user_message, full_reply)
                yield _ndjson_line({"type": "done"})
            except OllamaError as exc:
                yield _ndjson_line({"type": "error", "error": str(exc)})
            except Exception:
                yield _ndjson_line({"type": "error", "error": "Unexpected AI server error"})

        return StreamingResponse(stream_events(), media_type="application/x-ndjson")

    @api.post("/internal/suggest")
    async def internal_suggest(
        body: SuggestRequest,
        x_internal_secret: str | None = Header(default=None),
    ):
        _verify_internal_secret(active_settings.internal_shared_secret, x_internal_secret)

        try:
            context_payload = await get_context(body.sessionId)
        except BackendContextError as exc:
            raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

        try:
            prompt_messages = build_suggestion_messages(
                context_payload, body.fieldId, body.trigger
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        try:
            suggestion = (await llm.chat(prompt_messages)).strip()
        except OllamaError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc

        return {
            "fieldId": body.fieldId,
            "trigger": body.trigger,
            "suggestion": suggestion,
        }

    return api


app = create_app()
