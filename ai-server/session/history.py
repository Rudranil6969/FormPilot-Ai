from collections import deque
from threading import Lock


class SessionHistoryStore:
    """In-memory sliding-window conversation history per session."""

    def __init__(self, max_turns: int = 10) -> None:
        if max_turns <= 0:
            raise ValueError("max_turns must be positive")
        self.max_turns = max_turns
        self._max_messages = max_turns * 2
        self._sessions: dict[str, deque[dict[str, str]]] = {}
        self._lock = Lock()

    def get_messages(self, session_id: str) -> list[dict[str, str]]:
        with self._lock:
            history = self._sessions.get(session_id)
            return list(history) if history else []

    def append_turn(self, session_id: str, user_message: str, assistant_message: str) -> None:
        if not session_id:
            return
        with self._lock:
            history = self._sessions.get(session_id)
            if history is None:
                history = deque(maxlen=self._max_messages)
                self._sessions[session_id] = history
            history.append({"role": "user", "content": user_message})
            history.append({"role": "assistant", "content": assistant_message})

    def clear(self, session_id: str) -> None:
        with self._lock:
            self._sessions.pop(session_id, None)
