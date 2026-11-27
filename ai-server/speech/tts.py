from pathlib import Path
from threading import Lock
import numpy as np

from speech.audio_utils import (
    AUDIOSOCKET_SAMPLE_RATE,
    float32_to_pcm16_bytes,
    resample_float32,
)


class TextToSpeechError(Exception):
    pass


class PiperTTS:
    """Lazy wrapper around piper-tts producing 8 kHz 16-bit LE mono PCM."""

    def __init__(self, model_path: str = "") -> None:
        self.model_path = model_path.strip()
        self._voice = None
        self._lock = Lock()

    def _get_voice(self):
        if self._voice is not None:
            return self._voice
        if not self.model_path:
            raise TextToSpeechError(
                "PIPER_MODEL_PATH is not configured. Download a Piper .onnx voice model and set PIPER_MODEL_PATH in .env."
            )
        path = Path(self.model_path)
        if not path.exists():
            raise TextToSpeechError(f"Piper model file not found: {self.model_path}")

        with self._lock:
            if self._voice is None:
                from piper.voice import PiperVoice

                self._voice = PiperVoice.load(str(path))
        return self._voice

    def synthesize_pcm8k(self, text: str) -> bytes:
        clean = (text or "").strip()
        if not clean:
            return b""
        try:
            voice = self._get_voice()
            pcm_chunks: list[bytes] = []
            for chunk in voice.synthesize(clean):
                samples = np.asarray(chunk.audio_float_array, dtype=np.float32)
                resampled = resample_float32(samples, chunk.sample_rate, AUDIOSOCKET_SAMPLE_RATE)
                pcm_chunks.append(float32_to_pcm16_bytes(resampled))
            return b"".join(pcm_chunks)
        except TextToSpeechError:
            raise
        except Exception as exc:
            raise TextToSpeechError(f"Piper synthesis failed: {exc}") from exc
