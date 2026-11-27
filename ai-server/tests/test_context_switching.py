import asyncio
import json
import math
from pathlib import Path
import struct
import sys
import uuid
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from config import Settings
from session.history import SessionHistoryStore
from speech.audio_utils import AUDIOSOCKET_FRAME_BYTES, AUDIOSOCKET_FRAME_SAMPLES
from speech.audiosocket import (
    FRAME_AUDIO,
    FRAME_HANGUP,
    FRAME_UUID,
    AudioSocketServer,
    encode_frame,
    read_frame,
)
from speech.vad import EnergyVAD
from main import create_app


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
        audiosocket_port=0,
        enable_audiosocket=False,
        whisper_model="base.en",
        piper_model_path="",
        chat_history_limit=5,
    )


def make_tone_frame() -> bytes:
    samples = [
        int(10000 * math.sin(2.0 * math.pi * 440.0 * i / 8000.0))
        for i in range(AUDIOSOCKET_FRAME_SAMPLES)
    ]
    return struct.pack(f"<{AUDIOSOCKET_FRAME_SAMPLES}h", *samples)


def test_switching_field_mid_chat_changes_next_answer():
    state = {"activeFieldId": "email-field"}

    async def dynamic_context(session_id: str):
        return {
            "sessionId": session_id,
            "context": {
                "pageTitle": "Application",
                "activeFieldId": state["activeFieldId"],
                "fields": [
                    {
                        "fieldId": "email-field",
                        "type": "email",
                        "label": "Work Email",
                        "required": True,
                        "options": [],
                        "sensitive": False,
                    },
                    {
                        "fieldId": "start-date",
                        "type": "date",
                        "label": "Preferred Start Date",
                        "required": True,
                        "options": [],
                        "sensitive": False,
                    },
                ],
            },
        }

    class ContextAwareFakeLLM:
        async def stream_chat(self, messages):
            sys_prompt = messages[0]["content"]
            if '"fieldId": "start-date"' in sys_prompt.split('"activeField":')[1].split('"otherFieldLabels":')[0]:
                yield "Pick the date you can begin work."
            else:
                yield "Enter your company email address."

    app = create_app(
        settings=make_settings(),
        ollama_client=ContextAwareFakeLLM(),
        history_store=SessionHistoryStore(max_turns=5),
        context_fetcher=dynamic_context,
        enable_audiosocket=False,
    )
    client = TestClient(app)

    r1 = client.post(
        "/internal/chat",
        headers={"X-Internal-Secret": "test-secret"},
        json={"sessionId": "ctx-sess", "message": "what do I write here?"},
    )
    reply1 = "".join(
        json.loads(line).get("text", "")
        for line in r1.text.strip().splitlines()
        if json.loads(line).get("type") == "token"
    )
    assert "company email" in reply1

    # Switch focus mid-conversation
    state["activeFieldId"] = "start-date"

    r2 = client.post(
        "/internal/chat",
        headers={"X-Internal-Secret": "test-secret"},
        json={"sessionId": "ctx-sess", "message": "what do I write here?"},
    )
    reply2 = "".join(
        json.loads(line).get("text", "")
        for line in r2.text.strip().splitlines()
        if json.loads(line).get("type") == "token"
    )
    assert "begin work" in reply2


def test_switching_field_mid_call_changes_next_spoken_answer():
    state = {"activeFieldId": "email-field"}

    async def dynamic_context(session_id: str):
        return {
            "sessionId": session_id,
            "context": {
                "pageTitle": "Application",
                "activeFieldId": state["activeFieldId"],
                "fields": [
                    {
                        "fieldId": "email-field",
                        "type": "email",
                        "label": "Work Email",
                        "required": True,
                        "options": [],
                        "sensitive": False,
                    },
                    {
                        "fieldId": "team-size",
                        "type": "select",
                        "label": "Team Size",
                        "options": ["1-5", "6-20"],
                        "required": True,
                        "sensitive": False,
                    },
                ],
            },
        }

    class FakeSTT:
        def transcribe_pcm8k(self, _pcm: bytes) -> str:
            return "What goes in this field?"

    class FakeLLM:
        async def chat(self, messages):
            sys_prompt = messages[0]["content"]
            active_section = sys_prompt.split('"activeField":')[1].split('"otherFieldLabels":')[0]
            if '"fieldId": "team-size"' in active_section:
                return "Choose how many people are on your team."
            return "Enter your work email."

    class FakeTTS:
        def __init__(self):
            self.spoken = []

        def synthesize_pcm8k(self, text: str) -> bytes:
            self.spoken.append(text)
            return make_tone_frame()

    tts = FakeTTS()
    call_uuid = str(uuid.uuid4())

    async def run():
        server = AudioSocketServer(
            settings=make_settings(),
            ollama_client=FakeLLM(),
            history_store=SessionHistoryStore(max_turns=5),
            stt=FakeSTT(),
            tts=tts,
            call_lookup=lambda _u: asyncio.sleep(0, result={"sessionId": "call-sess"}),
            context_fetcher=dynamic_context,
            frame_interval_seconds=0.0,
            vad_factory=lambda: EnergyVAD(speech_start_frames=2, silence_end_frames=3),
        )
        await server.start()
        try:
            reader, writer = await asyncio.open_connection("127.0.0.1", server.bound_port)
            writer.write(encode_frame(FRAME_UUID, uuid.UUID(call_uuid).bytes))
            await writer.drain()

            # Read greeting frame
            await asyncio.wait_for(read_frame(reader), timeout=2.0)

            tone = make_tone_frame()
            silence = b"\x00" * AUDIOSOCKET_FRAME_BYTES

            # Turn 1: email-field
            for f in [tone, tone, tone, silence, silence, silence]:
                writer.write(encode_frame(FRAME_AUDIO, f))
            await writer.drain()
            await asyncio.wait_for(read_frame(reader), timeout=2.0)

            # Switch focused field in browser mid-call!
            state["activeFieldId"] = "team-size"

            # Turn 2: team-size
            for f in [tone, tone, tone, silence, silence, silence]:
                writer.write(encode_frame(FRAME_AUDIO, f))
            await writer.drain()
            await asyncio.wait_for(read_frame(reader), timeout=2.0)

            writer.write(encode_frame(FRAME_HANGUP))
            await writer.drain()
            writer.close()
            await writer.wait_closed()
        finally:
            await server.stop()

    asyncio.run(run())
    assert any("work email" in s for s in tts.spoken)
    assert any("people are on your team" in s for s in tts.spoken)
