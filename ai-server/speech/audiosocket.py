import asyncio
from collections.abc import Awaitable, Callable
import logging
import struct
from typing import Any
import uuid

from config import Settings
from llm.ollama_client import OllamaClient, OllamaError
from prompt.builder import build_chat_messages
from session.context_client import BackendContextError, fetch_call_context, fetch_session_context
from session.history import SessionHistoryStore
from speech.audio_utils import (
    AUDIOSOCKET_FRAME_BYTES,
    AUDIOSOCKET_FRAME_MS,
    chunk_pcm8k_frames,
)
from speech.stt import SpeechToTextError, WhisperSTT
from speech.tts import PiperTTS, TextToSpeechError
from speech.vad import EnergyVAD

logger = logging.getLogger("formpilot.audiosocket")

FRAME_HANGUP = 0x00
FRAME_UUID = 0x01
FRAME_DTMF = 0x03
FRAME_AUDIO = 0x10
FRAME_ERROR = 0xFF


def encode_frame(frame_type: int, payload: bytes = b"") -> bytes:
    if len(payload) > 65535:
        raise ValueError("AudioSocket frame payload exceeds 65535 bytes")
    return struct.pack(">BH", frame_type, len(payload)) + payload


async def read_frame(reader: asyncio.StreamReader) -> tuple[int, bytes] | None:
    try:
        header = await reader.readexactly(3)
    except asyncio.IncompleteReadError as exc:
        if len(exc.partial) == 0:
            return None
        raise EOFError("Truncated AudioSocket frame header") from exc

    frame_type, length = struct.unpack(">BH", header)
    if length == 0:
        return frame_type, b""

    try:
        payload = await reader.readexactly(length)
    except asyncio.IncompleteReadError as exc:
        raise EOFError("Truncated AudioSocket frame payload") from exc

    return frame_type, payload


class AudioSocketServer:
    """Asterisk AudioSocket TCP server for real-time voice guidance."""

    def __init__(
        self,
        settings: Settings,
        ollama_client: OllamaClient,
        history_store: SessionHistoryStore,
        stt: WhisperSTT | None = None,
        tts: PiperTTS | None = None,
        call_lookup: Callable[[str], Awaitable[dict[str, Any]]] | None = None,
        context_fetcher: Callable[[str], Awaitable[dict[str, Any]]] | None = None,
        frame_interval_seconds: float = AUDIOSOCKET_FRAME_MS / 1000.0,
        vad_factory: Callable[[], EnergyVAD] | None = None,
    ) -> None:
        self.settings = settings
        self.ollama_client = ollama_client
        self.history_store = history_store
        self.stt = stt or WhisperSTT(model_name=settings.whisper_model)
        self.tts = tts or PiperTTS(model_path=settings.piper_model_path)
        self._call_lookup = call_lookup
        self._context_fetcher = context_fetcher
        self.frame_interval_seconds = frame_interval_seconds
        self.vad_factory = vad_factory or EnergyVAD
        self._server: asyncio.AbstractServer | None = None

    @property
    def bound_port(self) -> int | None:
        if self._server and self._server.sockets:
            return self._server.sockets[0].getsockname()[1]
        return None

    async def start(self) -> None:
        self._server = await asyncio.start_server(
            self._handle_connection,
            host=self.settings.audiosocket_host,
            port=self.settings.audiosocket_port,
        )
        logger.info(
            "AudioSocket TCP server listening on %s:%s",
            self.settings.audiosocket_host,
            self.bound_port,
        )

    async def stop(self) -> None:
        if self._server is not None:
            self._server.close()
            await self._server.wait_closed()
            self._server = None

    async def _lookup_call(self, call_uuid: str) -> dict[str, Any]:
        if self._call_lookup is not None:
            return await self._call_lookup(call_uuid)
        return await fetch_call_context(
            backend_url=self.settings.backend_url,
            internal_secret=self.settings.internal_shared_secret,
            call_uuid=call_uuid,
        )

    async def _get_context(self, session_id: str) -> dict[str, Any]:
        if self._context_fetcher is not None:
            return await self._context_fetcher(session_id)
        return await fetch_session_context(
            backend_url=self.settings.backend_url,
            internal_secret=self.settings.internal_shared_secret,
            session_id=session_id,
        )

    async def _speak_text(self, writer: asyncio.StreamWriter, text: str) -> None:
        try:
            pcm_8k = await asyncio.to_thread(self.tts.synthesize_pcm8k, text)
        except TextToSpeechError as exc:
            logger.warning("TTS unavailable: %s", exc)
            writer.write(encode_frame(FRAME_ERROR, str(exc).encode("utf-8")[:512]))
            await writer.drain()
            return

        if not pcm_8k:
            return

        loop = asyncio.get_running_loop()
        next_tick = loop.time()
        for frame in chunk_pcm8k_frames(pcm_8k, AUDIOSOCKET_FRAME_BYTES):
            if writer.is_closing():
                break
            writer.write(encode_frame(FRAME_AUDIO, frame))
            await writer.drain()
            if self.frame_interval_seconds > 0:
                next_tick += self.frame_interval_seconds
                delay = next_tick - loop.time()
                if delay > 0:
                    await asyncio.sleep(delay)

    async def _process_utterance(
        self, writer: asyncio.StreamWriter, session_id: str, pcm_8k: bytes
    ) -> None:
        try:
            transcript = await asyncio.to_thread(self.stt.transcribe_pcm8k, pcm_8k)
        except SpeechToTextError as exc:
            logger.warning("STT error: %s", exc)
            await self._speak_text(
                writer, "Sorry, speech recognition is not ready yet. Please try again later."
            )
            return

        if not transcript:
            return

        try:
            context_payload = await self._get_context(session_id)
        except BackendContextError:
            await self._speak_text(
                writer, "Your browser session expired. Please generate a new pairing code."
            )
            return

        history = self.history_store.get_messages(session_id)
        messages = build_chat_messages(context_payload, history, transcript)

        try:
            reply = await self.ollama_client.chat(messages)
        except OllamaError as exc:
            await self._speak_text(writer, str(exc))
            return

        reply = reply.strip()
        if reply:
            self.history_store.append_turn(session_id, transcript, reply)
            await self._speak_text(writer, reply)

    async def _handle_connection(
        self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter
    ) -> None:
        try:
            first = await asyncio.wait_for(read_frame(reader), timeout=10.0)
            if first is None:
                return
            frame_type, payload = first
            if frame_type != FRAME_UUID or len(payload) != 16:
                writer.write(encode_frame(FRAME_ERROR, b"Expected 16-byte UUID frame"))
                writer.write(encode_frame(FRAME_HANGUP))
                await writer.drain()
                return

            call_uuid = str(uuid.UUID(bytes=payload))
            try:
                call_record = await self._lookup_call(call_uuid)
            except BackendContextError as exc:
                logger.info("Unlinked call %s: %s", call_uuid, exc)
                await self._speak_text(
                    writer,
                    "That pairing code was invalid or expired. Please try again with a new code.",
                )
                writer.write(encode_frame(FRAME_HANGUP))
                await writer.drain()
                return

            session_id = call_record["sessionId"]
            vad = self.vad_factory()
            silence_prompts = 0

            await self._speak_text(
                writer,
                "Connected to FormPilot. Ask a question about the current field, or press pound to hang up.",
            )

            while True:
                frame = await read_frame(reader)
                if frame is None:
                    break

                ftype, fpayload = frame
                if ftype == FRAME_HANGUP:
                    break
                if ftype == FRAME_ERROR:
                    logger.warning("AudioSocket error frame from Asterisk: %r", fpayload[:128])
                    break
                if ftype == FRAME_DTMF:
                    digit = fpayload.decode("ascii", errors="ignore")
                    if digit == "#":
                        writer.write(encode_frame(FRAME_HANGUP))
                        await writer.drain()
                        break
                    continue
                if ftype == FRAME_AUDIO:
                    event = vad.process_frame(fpayload)
                    if event is None:
                        continue
                    kind, audio_bytes = event
                    if kind == "silence_timeout":
                        silence_prompts += 1
                        if silence_prompts >= 2:
                            await self._speak_text(writer, "No speech detected. Goodbye.")
                            writer.write(encode_frame(FRAME_HANGUP))
                            await writer.drain()
                            break
                        await self._speak_text(
                            writer, "Still there? Ask a question about the field on your screen."
                        )
                    elif kind == "utterance":
                        silence_prompts = 0
                        await self._process_utterance(writer, session_id, audio_bytes)
                        vad.reset()
        except (asyncio.TimeoutError, EOFError, ConnectionResetError):
            pass
        except Exception:
            logger.exception("Unhandled error in AudioSocket connection")
        finally:
            if not writer.is_closing():
                writer.close()
                try:
                    await writer.wait_closed()
                except Exception:
                    pass
