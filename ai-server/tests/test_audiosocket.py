import asyncio
import math
from pathlib import Path
import struct
import sys
import uuid
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from config import Settings
from session.context_client import BackendContextError
from session.history import SessionHistoryStore
from speech.audio_utils import (
    AUDIOSOCKET_FRAME_BYTES,
    AUDIOSOCKET_FRAME_SAMPLES,
    chunk_pcm8k_frames,
    pcm8k_to_whisper_16k,
    resample_pcm16,
)
from speech.audiosocket import (
    FRAME_AUDIO,
    FRAME_DTMF,
    FRAME_HANGUP,
    FRAME_UUID,
    AudioSocketServer,
    encode_frame,
    read_frame,
)
from speech.vad import EnergyVAD


def make_settings(**overrides) -> Settings:
    defaults = dict(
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
        enable_audiosocket=True,
        whisper_model="base.en",
        piper_model_path="",
        chat_history_limit=5,
    )
    defaults.update(overrides)
    return Settings(**defaults)


def make_tone_frame(amplitude: int = 10000) -> bytes:
    samples = [
        int(amplitude * math.sin(2.0 * math.pi * 440.0 * i / 8000.0))
        for i in range(AUDIOSOCKET_FRAME_SAMPLES)
    ]
    return struct.pack(f"<{AUDIOSOCKET_FRAME_SAMPLES}h", *samples)


def test_audio_resampling_and_chunking():
    # 22050 Hz -> 8000 Hz
    src_samples = np.zeros(2205, dtype=np.int16).tobytes()  # 100ms at 22050Hz
    res = resample_pcm16(src_samples, 22050, 8000)
    assert len(res) == 1600  # 800 samples * 2 bytes

    # 8000 Hz -> 16000 Hz for Whisper
    f16k = pcm8k_to_whisper_16k(make_tone_frame())
    assert f16k.dtype == np.float32
    assert f16k.size == 320

    chunks = chunk_pcm8k_frames(b"\x01\x02" * 200)
    assert len(chunks) == 2
    assert all(len(c) == AUDIOSOCKET_FRAME_BYTES for c in chunks)


def test_vad_detects_utterance_and_silence_timeout():
    vad = EnergyVAD(
        energy_threshold=0.02,
        speech_start_frames=2,
        silence_end_frames=3,
        idle_timeout_frames=5,
    )
    silence = b"\x00" * AUDIOSOCKET_FRAME_BYTES
    tone = make_tone_frame()

    # 5 silent frames trigger silence_timeout
    events = [vad.process_frame(silence) for _ in range(5)]
    assert events[-1] == ("silence_timeout", b"")

    # 3 tone frames then 3 silence frames emit utterance
    assert vad.process_frame(tone) is None
    assert vad.process_frame(tone) is None
    assert vad.process_frame(tone) is None
    assert vad.process_frame(silence) is None
    assert vad.process_frame(silence) is None
    end_evt = vad.process_frame(silence)
    assert end_evt is not None
    assert end_evt[0] == "utterance"
    # 1 pre-roll frame + 3 tone frames + 3 trailing silence frames
    assert len(end_evt[1]) == 7 * AUDIOSOCKET_FRAME_BYTES


def test_audiosocket_server_full_call_and_hangup():
    class FakeSTT:
        def transcribe_pcm8k(self, pcm_bytes: bytes) -> str:
            assert len(pcm_bytes) > 0
            return "What goes in the Start Date field?"

    class FakeLLM:
        async def chat(self, messages):
            assert "Start Date" in messages[0]["content"]
            return "Pick the first day you plan to begin."

    class FakeTTS:
        def __init__(self):
            self.spoken = []

        def synthesize_pcm8k(self, text: str) -> bytes:
            self.spoken.append(text)
            return make_tone_frame() * 2

    tts = FakeTTS()
    call_uuid = str(uuid.uuid4())

    async def fake_call_lookup(u: str):
        assert u == call_uuid
        return {"sessionId": "phone-sess-1"}

    async def fake_ctx(_sid: str):
        return {
            "sessionId": "phone-sess-1",
            "context": {
                "pageTitle": "Onboarding",
                "activeFieldId": "start-date",
                "fields": [
                    {
                        "fieldId": "start-date",
                        "type": "date",
                        "label": "Start Date",
                        "required": True,
                        "options": [],
                        "sensitive": False,
                    }
                ],
            },
        }

    async def scenario():
        server = AudioSocketServer(
            settings=make_settings(),
            ollama_client=FakeLLM(),
            history_store=SessionHistoryStore(max_turns=5),
            stt=FakeSTT(),
            tts=tts,
            call_lookup=fake_call_lookup,
            context_fetcher=fake_ctx,
            frame_interval_seconds=0.0,
            vad_factory=lambda: EnergyVAD(speech_start_frames=2, silence_end_frames=3),
        )
        await server.start()
        try:
            reader, writer = await asyncio.open_connection("127.0.0.1", server.bound_port)
            writer.write(encode_frame(FRAME_UUID, uuid.UUID(call_uuid).bytes))
            await writer.drain()

            # Read 2 greeting audio frames
            for _ in range(2):
                ftype, fpayload = await asyncio.wait_for(read_frame(reader), timeout=2.0)
                assert ftype == FRAME_AUDIO
                assert len(fpayload) == AUDIOSOCKET_FRAME_BYTES

            # Send spoken question + silence
            tone = make_tone_frame()
            silence = b"\x00" * AUDIOSOCKET_FRAME_BYTES
            for frame in [tone, tone, tone, silence, silence, silence]:
                writer.write(encode_frame(FRAME_AUDIO, frame))
            await writer.drain()

            # Read 2 reply audio frames
            for _ in range(2):
                ftype, fpayload = await asyncio.wait_for(read_frame(reader), timeout=2.0)
                assert ftype == FRAME_AUDIO
                assert len(fpayload) == AUDIOSOCKET_FRAME_BYTES

            # Send DTMF '#' to hang up
            writer.write(encode_frame(FRAME_DTMF, b"#"))
            await writer.drain()
            hangup_frame = await asyncio.wait_for(read_frame(reader), timeout=2.0)
            assert hangup_frame == (FRAME_HANGUP, b"")

            writer.close()
            await writer.wait_closed()
        finally:
            await server.stop()

    asyncio.run(scenario())
    assert any("Pick the first day" in s for s in tts.spoken)


def test_audiosocket_server_rejects_unlinked_uuid():
    class FakeTTS:
        def __init__(self):
            self.spoken = []

        def synthesize_pcm8k(self, text: str) -> bytes:
            self.spoken.append(text)
            return make_tone_frame()

    tts = FakeTTS()

    async def missing_call(_u: str):
        raise BackendContextError("Not linked", 404)

    async def scenario():
        server = AudioSocketServer(
            settings=make_settings(),
            ollama_client=None,
            history_store=SessionHistoryStore(max_turns=5),
            tts=tts,
            call_lookup=missing_call,
            frame_interval_seconds=0.0,
        )
        await server.start()
        try:
            reader, writer = await asyncio.open_connection("127.0.0.1", server.bound_port)
            writer.write(encode_frame(FRAME_UUID, uuid.uuid4().bytes))
            await writer.drain()

            ftype, _ = await asyncio.wait_for(read_frame(reader), timeout=2.0)
            assert ftype == FRAME_AUDIO
            ftype2, _ = await asyncio.wait_for(read_frame(reader), timeout=2.0)
            assert ftype2 == FRAME_HANGUP
            writer.close()
            await writer.wait_closed()
        finally:
            await server.stop()

    asyncio.run(scenario())
    assert any("invalid or expired" in s for s in tts.spoken)
