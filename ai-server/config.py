from dataclasses import dataclass
import os
from pathlib import Path
from dotenv import load_dotenv

ROOT_ENV_PATH = Path(__file__).resolve().parent.parent / ".env"


def _parse_positive_int(raw: str | None, fallback: int, name: str) -> int:
    if raw is None or raw == "":
        return fallback
    try:
        value = int(raw)
    except ValueError as exc:
        raise ValueError(f"Invalid positive integer for {name}: {raw!r}") from exc
    if value <= 0:
        raise ValueError(f"Invalid positive integer for {name}: {raw!r}")
    return value


@dataclass(frozen=True)
class Settings:
    host: str
    port: int
    backend_url: str
    ollama_url: str
    ollama_model: str
    ollama_timeout_ms: int
    health_check_timeout_ms: int
    internal_shared_secret: str
    audiosocket_host: str
    audiosocket_port: int
    chat_history_limit: int = 10
    enable_audiosocket: bool = True
    whisper_model: str = "base.en"
    piper_model_path: str = ""


def _parse_bool(raw: str | None, fallback: bool) -> bool:
    if raw is None or raw == "":
        return fallback
    return raw.strip().lower() in ("1", "true", "yes", "on")


def load_settings(load_env_file: bool = True) -> Settings:
    if load_env_file:
        load_dotenv(dotenv_path=ROOT_ENV_PATH)

    return Settings(
        host=os.getenv("AI_SERVER_HOST", "127.0.0.1"),
        port=_parse_positive_int(os.getenv("AI_SERVER_PORT"), 8000, "AI_SERVER_PORT"),
        backend_url=os.getenv("BACKEND_URL", "http://127.0.0.1:3000").rstrip("/"),
        ollama_url=os.getenv("OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/"),
        ollama_model=os.getenv("OLLAMA_MODEL", "llama3.2:3b"),
        ollama_timeout_ms=_parse_positive_int(
            os.getenv("OLLAMA_TIMEOUT_MS"), 30000, "OLLAMA_TIMEOUT_MS"
        ),
        health_check_timeout_ms=_parse_positive_int(
            os.getenv("HEALTH_CHECK_TIMEOUT_MS"), 2000, "HEALTH_CHECK_TIMEOUT_MS"
        ),
        internal_shared_secret=os.getenv("INTERNAL_SHARED_SECRET", ""),
        audiosocket_host=os.getenv("AUDIOSOCKET_HOST", "127.0.0.1"),
        audiosocket_port=_parse_positive_int(
            os.getenv("AUDIOSOCKET_PORT"), 9092, "AUDIOSOCKET_PORT"
        ),
        enable_audiosocket=_parse_bool(os.getenv("ENABLE_AUDIOSOCKET"), True),
        whisper_model=os.getenv("WHISPER_MODEL", "base.en"),
        piper_model_path=os.getenv("PIPER_MODEL_PATH", ""),
        chat_history_limit=_parse_positive_int(
            os.getenv("CHAT_HISTORY_LIMIT"), 10, "CHAT_HISTORY_LIMIT"
        ),
    )
