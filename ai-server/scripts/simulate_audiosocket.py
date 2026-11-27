#!/usr/bin/env python3
"""Standalone AudioSocket test client (runs without Asterisk).

Usage:
  1) Self-test with embedded mock AudioSocket server (no Ollama/Whisper/Piper needed):
     .venv/bin/python scripts/test_audiosocket.py --self-test

  2) Against a running AudioSocket server (and linked backend call UUID):
     .venv/bin/python scripts/test_audiosocket.py --host 127.0.0.1 --port 9092 --uuid <call-uuid>
"""

import argparse
import asyncio
import math
from pathlib import Path
import struct
import sys
import uuid
import wave

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from config import Settings
from session.history import SessionHistoryStore
from speech.audio_utils import AUDIOSOCKET_FRAME_BYTES, AUDIOSOCKET_FRAME_SAMPLES, AUDIOSOCKET_SAMPLE_RATE
from speech.audiosocket import (
    FRAME_AUDIO,
    FRAME_ERROR,
    FRAME_HANGUP,
    FRAME_UUID,
    AudioSocketServer,
    encode_frame,
    read_frame,
)
from speech.vad import EnergyVAD


def generate_synthetic_speech_and_silence() -> list[bytes]:
    """Generate 0.4s of 440 Hz tone (triggers VAD) followed by 0.8s of silence."""
    frames: list[bytes] = []
    # 20 frames * 20ms = 400ms active tone
    for frame_idx in range(20):
        samples = []
        for s in range(AUDIOSOCKET_FRAME_SAMPLES):
            t = (frame_idx * AUDIOSOCKET_FRAME_SAMPLES + s) / AUDIOSOCKET_SAMPLE_RATE
            val = int(12000 * math.sin(2.0 * math.pi * 440.0 * t))
            samples.append(val)
        frames.append(struct.pack(f"<{AUDIOSOCKET_FRAME_SAMPLES}h", *samples))

    # 40 frames * 20ms = 800ms silence to close utterance
    silence = b"\x00" * AUDIOSOCKET_FRAME_BYTES
    frames.extend([silence] * 40)
    return frames


def load_wav_frames(wav_path: str) -> list[bytes]:
    with wave.open(wav_path, "rb") as wf:
        if wf.getnchannels() != 1 or wf.getsampwidth() != 2 or wf.getframerate() != 8000:
            raise ValueError("Input WAV must be 8 kHz, 16-bit mono PCM")
        raw = wf.readframes(wf.getnframes())
    frames = []
    for i in range(0, len(raw), AUDIOSOCKET_FRAME_BYTES):
        chunk = raw[i : i + AUDIOSOCKET_FRAME_BYTES]
        if len(chunk) < AUDIOSOCKET_FRAME_BYTES:
            chunk += b"\x00" * (AUDIOSOCKET_FRAME_BYTES - len(chunk))
        frames.append(chunk)
    frames.extend([b"\x00" * AUDIOSOCKET_FRAME_BYTES] * 35)
    return frames


async def run_client(host: str, port: int, call_uuid: str, wav_path: str | None, out_wav: str | None) -> int:
    reader, writer = await asyncio.open_connection(host, port)
    parsed_uuid = uuid.UUID(call_uuid)

    writer.write(encode_frame(FRAME_UUID, parsed_uuid.bytes))
    await writer.drain()

    received_audio = bytearray()
    errors: list[str] = []

    async def read_until_quiet(quiet_seconds: float = 0.6) -> None:
        while True:
            try:
                frame = await asyncio.wait_for(read_frame(reader), timeout=quiet_seconds)
            except asyncio.TimeoutError:
                break
            if frame is None:
                break
            ftype, fpayload = frame
            if ftype == FRAME_AUDIO:
                received_audio.extend(fpayload)
            elif ftype == FRAME_ERROR:
                errors.append(fpayload.decode("utf-8", errors="replace"))
            elif ftype == FRAME_HANGUP:
                break

    # Read greeting audio
    await read_until_quiet(quiet_seconds=0.8)
    greeting_bytes = len(received_audio)

    # Stream caller question audio frames
    input_frames = load_wav_frames(wav_path) if wav_path else generate_synthetic_speech_and_silence()
    for frame in input_frames:
        writer.write(encode_frame(FRAME_AUDIO, frame))
        await writer.drain()
        await asyncio.sleep(0.005)

    # Read AI reply audio frames
    await read_until_quiet(quiet_seconds=1.5)

    writer.write(encode_frame(FRAME_HANGUP))
    await writer.drain()
    writer.close()
    await writer.wait_closed()

    if out_wav and received_audio:
        with wave.open(out_wav, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(8000)
            wf.writeframes(bytes(received_audio))

    print(
        f"AudioSocket test finished: greeting_bytes={greeting_bytes}, "
        f"total_received_audio_bytes={len(received_audio)}, errors={errors}"
    )
    return 0 if len(received_audio) > greeting_bytes and not errors else 1


async def run_self_test() -> int:
    class MockSTT:
        def transcribe_pcm8k(self, pcm_bytes: bytes) -> str:
            assert len(pcm_bytes) > 0
            return "What do I write in this field?"

    class MockLLM:
        async def chat(self, messages):
            assert "Contact Email" in messages[0]["content"]
            return "Enter your work email address, for example alex@example.com."

    class MockTTS:
        def synthesize_pcm8k(self, text: str) -> bytes:
            # 10 frames (200ms) of 8 kHz tone proportional to text length
            assert len(text) > 0
            return b"\x10\x00" * (AUDIOSOCKET_FRAME_SAMPLES * 10)

    test_uuid = str(uuid.uuid4())

    async def fake_call_lookup(call_uuid: str):
        assert call_uuid == test_uuid
        return {"sessionId": "self-test-session"}

    async def fake_context_fetcher(session_id: str):
        assert session_id == "self-test-session"
        return {
            "sessionId": session_id,
            "context": {
                "pageTitle": "Self Test Form",
                "activeFieldId": "contact-email",
                "fields": [
                    {
                        "fieldId": "contact-email",
                        "type": "email",
                        "label": "Contact Email",
                        "instructions": "Work email only.",
                        "required": True,
                        "options": [],
                        "sensitive": False,
                    }
                ],
            },
        }

    settings = Settings(
        host="127.0.0.1",
        port=8000,
        backend_url="http://127.0.0.1:3000",
        ollama_url="http://127.0.0.1:11434",
        ollama_model="llama3.2:3b",
        ollama_timeout_ms=5000,
        health_check_timeout_ms=500,
        internal_shared_secret="self-test",
        audiosocket_host="127.0.0.1",
        audiosocket_port=0,
        enable_audiosocket=True,
        whisper_model="base.en",
        piper_model_path="",
        chat_history_limit=5,
    )

    server = AudioSocketServer(
        settings=settings,
        ollama_client=MockLLM(),
        history_store=SessionHistoryStore(max_turns=5),
        stt=MockSTT(),
        tts=MockTTS(),
        call_lookup=fake_call_lookup,
        context_fetcher=fake_context_fetcher,
        frame_interval_seconds=0.002,
        vad_factory=lambda: EnergyVAD(speech_start_frames=2, silence_end_frames=10),
    )

    await server.start()
    try:
        return await run_client("127.0.0.1", server.bound_port, test_uuid, None, None)
    finally:
        await server.stop()


def main() -> int:
    parser = argparse.ArgumentParser(description="Test FormPilot-AI AudioSocket service")
    parser.add_argument("--self-test", action="store_true", help="Run embedded mock end-to-end test")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=9092)
    parser.add_argument("--uuid", default=str(uuid.uuid4()))
    parser.add_argument("--wav", default=None, help="Optional 8kHz 16-bit mono WAV input")
    parser.add_argument("--out-wav", default=None, help="Optional path to save received 8kHz WAV")
    args = parser.parse_args()

    if args.self_test:
        return asyncio.run(run_self_test())
    return asyncio.run(run_client(args.host, args.port, args.uuid, args.wav, args.out_wav))


if __name__ == "__main__":
    raise SystemExit(main())
