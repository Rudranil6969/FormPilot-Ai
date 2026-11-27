from threading import Lock
from speech.audio_utils import pcm8k_to_whisper_16k


class SpeechToTextError(Exception):
    pass


class WhisperSTT:
    """Lazy wrapper around faster-whisper for 8 kHz phone audio transcription."""

    def __init__(self, model_name: str = "base.en", device: str = "cpu", compute_type: str = "int8") -> None:
        self.model_name = model_name
        self.device = device
        self.compute_type = compute_type
        self._model = None
        self._lock = Lock()

    def _get_model(self):
        if self._model is not None:
            return self._model
        with self._lock:
            if self._model is None:
                from faster_whisper import WhisperModel

                self._model = WhisperModel(
                    self.model_name,
                    device=self.device,
                    compute_type=self.compute_type,
                )
        return self._model

    def transcribe_pcm8k(self, pcm_8k_bytes: bytes) -> str:
        audio_16k = pcm8k_to_whisper_16k(pcm_8k_bytes)
        if audio_16k.size == 0:
            return ""
        try:
            model = self._get_model()
            segments, _info = model.transcribe(audio_16k, language="en", vad_filter=False)
            parts = [seg.text.strip() for seg in segments if getattr(seg, "text", "").strip()]
            return " ".join(parts).strip()
        except Exception as exc:
            raise SpeechToTextError(f"Whisper transcription failed: {exc}") from exc
