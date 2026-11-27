import numpy as np


class EnergyVAD:
    """Frame-based RMS voice activity detector for 8 kHz 16-bit LE mono PCM."""

    def __init__(
        self,
        energy_threshold: float = 0.015,
        speech_start_frames: int = 3,
        silence_end_frames: int = 30,
        max_utterance_frames: int = 750,
        idle_timeout_frames: int = 500,
    ) -> None:
        self.energy_threshold = energy_threshold
        self.speech_start_frames = speech_start_frames
        self.silence_end_frames = silence_end_frames
        self.max_utterance_frames = max_utterance_frames
        self.idle_timeout_frames = idle_timeout_frames

        self._speaking = False
        self._active_streak = 0
        self._silence_streak = 0
        self._idle_frames = 0
        self._pre_roll: list[bytes] = []
        self._buffer: list[bytes] = []

    @staticmethod
    def frame_rms(pcm_frame: bytes) -> float:
        usable = len(pcm_frame) - (len(pcm_frame) % 2)
        if usable <= 0:
            return 0.0
        samples = np.frombuffer(pcm_frame[:usable], dtype="<i2").astype(np.float32) / 32768.0
        return float(np.sqrt(np.mean(samples * samples)))

    def reset(self) -> None:
        self._speaking = False
        self._active_streak = 0
        self._silence_streak = 0
        self._idle_frames = 0
        self._pre_roll.clear()
        self._buffer.clear()

    def process_frame(self, pcm_frame: bytes) -> tuple[str, bytes] | None:
        if not pcm_frame:
            return None

        rms = self.frame_rms(pcm_frame)
        is_speech = rms >= self.energy_threshold

        if not self._speaking:
            if is_speech:
                self._active_streak += 1
                self._pre_roll.append(pcm_frame)
                if self._active_streak >= self.speech_start_frames:
                    self._speaking = True
                    self._buffer = list(self._pre_roll)
                    self._pre_roll.clear()
                    self._silence_streak = 0
                    self._idle_frames = 0
            else:
                self._active_streak = 0
                self._pre_roll = [pcm_frame]
                self._idle_frames += 1
                if self._idle_frames >= self.idle_timeout_frames:
                    self._idle_frames = 0
                    return ("silence_timeout", b"")
            return None

        self._buffer.append(pcm_frame)
        if is_speech:
            self._silence_streak = 0
        else:
            self._silence_streak += 1

        if (
            self._silence_streak >= self.silence_end_frames
            or len(self._buffer) >= self.max_utterance_frames
        ):
            utterance = b"".join(self._buffer)
            self.reset()
            return ("utterance", utterance)

        return None

    def flush(self) -> bytes:
        if not self._speaking or not self._buffer:
            self.reset()
            return b""
        utterance = b"".join(self._buffer)
        self.reset()
        return utterance
