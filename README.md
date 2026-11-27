# FormPilot-AI

**FormPilot-AI** is a privacy-first Chrome Manifest V3 extension that detects form fields (including Google Forms custom ARIA controls) and helps users understand what to fill in via **streaming text chat**, **browser push-to-talk voice**, and **Asterisk phone calls**, powered by a **local Ollama LLM**.

---

## Key Privacy & Safety Guarantees
- **Never reads or transmits** values from password, payment card (`cc-*`), OTP (`one-time-code`), government ID, or hidden fields.
- **Metadata by default**: only field labels, types, instructions, options, and validation errors are sent; typed text of the active non-sensitive field is sent only if explicitly enabled in popup settings.
- **Never auto-fills or submits** any form.
- **Untrusted page isolation**: all scraped form text enters the LLM prompt inside `<UNTRUSTED_FORM_DATA>...</UNTRUSTED_FORM_DATA>` with explicit prompt-injection defenses; model output is always rendered via `textContent` (never `innerHTML`).
- **No field value or audio logging** on backend or AI server.

---

## Architecture

```
Form page
  content.js  <->  background.js  <->  backend (Express :3000)  <->  ai-server (FastAPI :8000)  <->  Ollama (:11434)
                                            ^                            ^
Phone / softphone -> Asterisk --------------+ (pairing)                  |
                     Asterisk ------- AudioSocket TCP (:9092) -----------+
```

- **`extension/`** (Chrome MV3, plain JS, no build step): detects fields (`fieldExtractor.js`), debounces context updates (`contextSync.js`), watches proactive triggers (`proactiveMonitor.js`), renders an isolated closed Shadow DOM UI (`shadowPanel.js`), handles Web Speech API (`voiceController.js`), and routes all network calls through `background.js`.
- **`backend/`** (Node.js LTS + Express): source of truth for sessions, context, monotonic sequence ordering, pairing codes, CORS restriction, and SSE/NDJSON streaming proxy.
- **`ai-server/`** (Python 3.11+ + FastAPI): prompt builder, sliding-window chat history, Ollama `/api/chat` streaming client, and AudioSocket TCP server (`:9092`) with VAD, `faster-whisper` STT, and Piper TTS.
- **`pbx/`** (Asterisk PJSIP + Docker): PJSIP softphone endpoint (`1001`), pairing dialplan (`700`), and `AudioSocket()` bridge.

---

## Setup from a Clean Machine

### Prerequisites
- **Node.js LTS** (tested with Node 22)
- **Python 3.11+** (tested with Python 3.13)
- **Ollama** (`https://ollama.com`)
- **Google Chrome**
- *(Optional, for phone calls)* **Docker** + a SIP softphone (Linphone, Zoiper, or MicroSIP) + a Piper `.onnx` voice model

### 1. Clone and configure environment
```bash
cp .env.example .env
```
Edit `.env` and set a strong `INTERNAL_SHARED_SECRET`.

### 2. Pull the local Ollama model
```bash
ollama serve
ollama pull llama3.2:3b
```

### 3. Install AI server dependencies
```bash
cd ai-server
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
cd ..
```

### 4. Install backend (and optional extension test runner) dependencies
```bash
cd backend && npm install && cd ..
npm install
```

### 5. Load the Chrome extension
1. Open `chrome://extensions` in Chrome and enable **Developer mode**.
2. Click **Load unpacked** and select `extension/`.
3. Copy the assigned Extension ID and update `EXTENSION_ORIGIN=chrome-extension://<your-extension-id>` in `.env`.

### 6. (Optional) Configure Asterisk for phone calls
1. Download a Piper ONNX voice model (`.onnx` + `.onnx.json`) and set `PIPER_MODEL_PATH=/path/to/model.onnx` in `.env`.
2. Create `pbx/pjsip_secrets.conf` from `pbx/pjsip_secrets.conf.example` with your softphone password.
3. Start Asterisk via Docker:
   ```bash
   cd pbx
   INTERNAL_SHARED_SECRET=<same-secret-as-.env> docker compose up -d
   ```

---

## Environment Variables (`.env.example`)

| Variable | Default | Purpose |
|---|---|---|
| `NODE_ENV` | `development` | Node runtime environment |
| `BACKEND_HOST` / `BACKEND_PORT` | `127.0.0.1` / `3000` | Express bind address and port |
| `BACKEND_URL` | `http://127.0.0.1:3000` | Backend base URL used by AI server |
| `AI_SERVER_HOST` / `AI_SERVER_PORT` | `127.0.0.1` / `8000` | FastAPI bind address and port |
| `AI_SERVER_URL` | `http://127.0.0.1:8000` | AI server base URL used by backend |
| `AUDIOSOCKET_HOST` / `AUDIOSOCKET_PORT` | `127.0.0.1` / `9092` | AudioSocket TCP bind address and port |
| `ENABLE_AUDIOSOCKET` | `true` | Enable/disable AudioSocket TCP listener |
| `OLLAMA_URL` | `http://127.0.0.1:11434` | Local Ollama API URL |
| `OLLAMA_MODEL` | `llama3.2:3b` | Ollama model name |
| `OLLAMA_TIMEOUT_MS` | `30000` | LLM request timeout in milliseconds |
| `HEALTH_CHECK_TIMEOUT_MS` | `2000` | Dependency probe timeout in `/health` |
| `WHISPER_MODEL` | `base.en` | `faster-whisper` model size or path |
| `PIPER_MODEL_PATH` | *(empty)* | Path to Piper `.onnx` voice file |
| `INTERNAL_SHARED_SECRET` | *(change me)* | Shared secret for internal & phone APIs |
| `EXTENSION_ORIGIN` | `chrome-extension://...` | Allowed Chrome extension CORS origin |
| `SESSION_TTL_SECONDS` | `3600` | Session expiry TTL |
| `PAIR_CODE_TTL_SECONDS` | `600` | Phone pairing code TTL (10 minutes) |
| `CHAT_HISTORY_LIMIT` | `10` | Max conversation turns kept per session |

---

## How to Run

### Start Backend + AI Server with one command
```bash
./scripts/start.sh
# or: npm start
```
Verify health:
```bash
curl -s http://127.0.0.1:3000/health | python3 -m json.tool
```

### Run all automated tests
```bash
npm test
cd ai-server && .venv/bin/pytest -v
```

---

## Troubleshooting
- **`/health` shows `ollama: down` or `modelAvailable: false`**: Start Ollama (`ollama serve`) and run `ollama pull llama3.2:3b`.
- **Extension gets `403 Origin not allowed`**: Ensure `EXTENSION_ORIGIN` in `.env` matches the exact `chrome-extension://<id>` shown in `chrome://extensions`, then restart the backend.
- **Voice input disabled or mic denied**: Check Chrome site microphone permissions; text chat continues to work as a fallback. Note that Chrome's Web Speech API may send voice audio to Google's online speech service.
- **Docker Asterisk cannot reach host on Linux**: Bind backend/AudioSocket to the Docker bridge IP or configure firewall rules so ports `3000`/`8000`/`9092` are reachable only from Docker, never from the LAN.

---

## Known Limitations
- Sessions, chat history, and pairing codes are stored in memory (`InMemorySessionStore`) and reset if the backend or AI server restarts.
- Extension host permissions are scoped to `https://docs.google.com/forms/*`, `http://127.0.0.1/*`, and `http://localhost/*`.
- Phone calls require a locally downloaded `faster-whisper` model, Piper `.onnx` voice model, and Asterisk (Docker or Linux/WSL).
