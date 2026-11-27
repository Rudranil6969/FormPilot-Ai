# Phase 5: Phone Calls with Asterisk & AudioSocket

## What was done
- **Backend pairing & phone link (`backend/`)**:
  - Added `POST /api/sessions/:id/pair` (session-authenticated) returning a single-use 6-digit pairing code with a 10-minute TTL (`PAIR_CODE_TTL_SECONDS=600`).
  - Added `POST /api/phone/link` and `GET /api/phone/calls/:callUuid` (authenticated via `X-Internal-Secret`), accepting both JSON and `application/x-www-form-urlencoded` (from Asterisk `CURL()`), enforcing single-use consumption, 10-minute expiry, and attempt-rate lockout (`429`).
- **Extension UI (`extension/shadowPanel.js`, `extension/content.js`, `extension/background.js`)**:
  - Added a **Get Phone Code** button in the panel so users can generate a 6-digit pairing code for the active browser session.
- **AI server AudioSocket & speech pipeline (`ai-server/`)**:
  - Implemented `ai-server/speech/audiosocket.py`: async TCP server (`AUDIOSOCKET_HOST:AUDIOSOCKET_PORT`, default `127.0.0.1:9092`) implementing the 3-byte AudioSocket header (`>BH`) and frame types (`0x00` hang-up, `0x01` 16-byte UUID, `0x03` DTMF, `0x10` 8 kHz 16-bit LE mono PCM audio, `0xff` error), pacing outgoing frames at 20 ms (`320` bytes/frame).
  - Implemented `ai-server/speech/vad.py` (`EnergyVAD` for utterance segmentation and silence timeouts), `ai-server/speech/audio_utils.py` (resampling between 8 kHz, 16 kHz Whisper input, and Piper output rates), `ai-server/speech/stt.py` (`WhisperSTT` via `faster-whisper`), and `ai-server/speech/tts.py` (`PiperTTS` via `piper-tts`).
  - Integrated `AudioSocketServer` into `ai-server/main.py` FastAPI lifespan (`ENABLE_AUDIOSOCKET=true`).
  - Added standalone AudioSocket test script `ai-server/scripts/simulate_audiosocket.py` to test the AudioSocket protocol without Asterisk.
- **Asterisk PJSIP & Docker setup (`pbx/`)**:
  - `pbx/asterisk.conf`, `pbx/pjsip.conf` (PJSIP UDP transport + endpoint `1001` pulling password from untracked `pbx/pjsip_secrets.conf` via `#include`), `pbx/pjsip_secrets.conf.example`, `pbx/rtp.conf`, `pbx/extensions.conf` (answers extension `700`, `Read()`s 6-digit code with up to 3 tries, generates RFC 4122 UUID, posts to `/api/phone/link`, connects `AudioSocket()`), and `pbx/docker-compose.yml` exposing **only** SIP (`5060/udp`) and RTP (`10000-10099/udp`).

## API note verified against installed libraries
- `piper-tts==1.8.0` uses `PiperVoice.synthesize(text)` yielding `AudioChunk` objects (`chunk.audio_float_array` + `chunk.sample_rate`), rather than `synthesize_stream_raw` from older `1.2.x` releases. `ai-server/speech/tts.py` uses this verified `1.8.0` API.

## How Docker Asterisk reaches host services safely
- `pbx/docker-compose.yml` maps `host.docker.internal:host-gateway` so Asterisk inside Docker calls `http://host.docker.internal:3000/api/phone/link` and `AudioSocket(..., host.docker.internal:9092)`.
- Backend (`:3000`) and AI server (`:8000`, `:9092`) stay bound to localhost / host-internal bridge on Docker Desktop for Mac (or on Linux/WSL, bind only to the `docker0` bridge IP or localhost + firewall rule so LAN hosts cannot reach ports `3000`, `8000`, or `9092` directly). Only SIP (`5060/udp`) and RTP (`10000-10099/udp`) are published by Docker for LAN softphone clients.

## Automated tests and acceptance checks run
- `ai-server`: `.venv/bin/pytest -v` — **12 passed, 0 failed** (including AudioSocket frame/resampling, VAD utterance & silence timeout, full TCP AudioSocket call + DTMF `#` hang-up, and unlinked UUID rejection).
- `ai-server`: `.venv/bin/python scripts/simulate_audiosocket.py --self-test` — passed (`greeting_bytes=3200, total_received_audio_bytes=6400, errors=[]`).
- `backend`: `npm run test:backend` — **13 passed, 0 failed** (including pairing code creation, single-use linking, 10-minute expiry, and wrong-attempt lockout).
- `extension`: `npm run test:extension` — **8 passed, 0 failed**.
- Note: Docker and Asterisk are not installed in this environment, so live SIP/softphone calls and real Piper/Whisper model downloads must be tested manually by the user.

## Manual test steps (softphone + Asterisk)
1. Download a Piper ONNX voice model (for example `en_US-lessac-medium.onnx` + `.onnx.json`) and set `PIPER_MODEL_PATH=/absolute/path/to/en_US-lessac-medium.onnx` in `.env`. Ensure `ollama serve` has `llama3.2:3b` pulled.
2. Create `pbx/pjsip_secrets.conf` from `pbx/pjsip_secrets.conf.example` and set a strong softphone password.
3. Start `ai-server` (`ENABLE_AUDIOSOCKET=true`), `backend`, and Asterisk:
   ```bash
   cd pbx && INTERNAL_SHARED_SECRET=<same-secret-as-.env> docker compose up -d
   ```
   (On Docker Desktop for Mac, `host.docker.internal` reaches services bound to localhost; if running Linux/WSL Docker and services bind only `127.0.0.1`, bind backend/AudioSocket to the Docker bridge IP or use `network_mode: host` with firewall rules blocking `3000`/`8000`/`9092` externally.)
4. Register a SIP softphone (Linphone, Zoiper, or MicroSIP) as user `1001` against `<host-ip>:5060` using your `pjsip_secrets.conf` password.
5. Open a form in Chrome, focus a question, click **Get Phone Code** in the FormPilot-AI panel, dial `700` from the softphone, enter the 6-digit code, and ask `"What do I write here?"`.
   Expected: you hear an answer describing the currently focused browser field.
6. Test AudioSocket without Asterisk against a running `ai-server` + linked call UUID:
   ```bash
   cd ai-server
   .venv/bin/python scripts/simulate_audiosocket.py --host 127.0.0.1 --port 9092 --uuid <linked-uuid> --out-wav /tmp/reply.wav
   ```
