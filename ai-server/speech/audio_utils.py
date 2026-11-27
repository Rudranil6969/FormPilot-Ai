import numpy as np

AUDIOSOCKET_SAMPLE_RATE = 8000
AUDIOSOCKET_FRAME_MS = 20
AUDIOSOCKET_FRAME_SAMPLES = 160  # 8000 * 0.020
AUDIOSOCKET_FRAME_BYTES = 320    # 160 * 2 bytes (16-bit LE mono)


def resample_float32(samples: np.ndarray, src_rate: int, dst_rate: int) -> np.ndarray:
    if samples.size == 0 or src_rate == dst_rate:
        return samples.astype(np.float32, copy=False)
    dst_len = max(1, int(round(samples.size * dst_rate / src_rate)))
    src_positions = np.linspace(0.0, samples.size - 1, num=dst_len, dtype=np.float64)
    resampled = np.interp(src_positions, np.arange(samples.size, dtype=np.float64), samples)
    return resampled.astype(np.float32)


def pcm16_bytes_to_float32(pcm_bytes: bytes) -> np.ndarray:
    if not pcm_bytes:
        return np.zeros(0, dtype=np.float32)
    usable = len(pcm_bytes) - (len(pcm_bytes) % 2)
    if usable <= 0:
        return np.zeros(0, dtype=np.float32)
    arr = np.frombuffer(pcm_bytes[:usable], dtype="<i2").astype(np.float32)
    return arr / 32768.0


def float32_to_pcm16_bytes(samples: np.ndarray) -> bytes:
    if samples.size == 0:
        return b""
    clipped = np.clip(samples, -1.0, 1.0)
    int16 = np.round(clipped * 32767.0).astype("<i2")
    return int16.tobytes()


def resample_pcm16(pcm_bytes: bytes, src_rate: int, dst_rate: int) -> bytes:
    if not pcm_bytes or src_rate == dst_rate:
        return pcm_bytes
    float_samples = pcm16_bytes_to_float32(pcm_bytes)
    resampled = resample_float32(float_samples, src_rate, dst_rate)
    return float32_to_pcm16_bytes(resampled)


def pcm8k_to_whisper_16k(pcm_bytes: bytes) -> np.ndarray:
    float_8k = pcm16_bytes_to_float32(pcm_bytes)
    return resample_float32(float_8k, AUDIOSOCKET_SAMPLE_RATE, 16000)


def chunk_pcm8k_frames(pcm_bytes: bytes, frame_bytes: int = AUDIOSOCKET_FRAME_BYTES) -> list[bytes]:
    if not pcm_bytes:
        return []
    frames: list[bytes] = []
    for offset in range(0, len(pcm_bytes), frame_bytes):
        chunk = pcm_bytes[offset : offset + frame_bytes]
        if len(chunk) < frame_bytes:
            chunk = chunk + b"\x00" * (frame_bytes - len(chunk))
        frames.append(chunk)
    return frames
