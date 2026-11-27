# Phase 0: Setup

## What was done
- Created the `FormPilot-AI` project directory layout:
  - `extension/` (`popup/`, `icons/`)
  - `backend/` (`server.js`, `app.js`, `config.js`, `routes/`, `controllers/`, `services/`, `models/`, `tests/`)
  - `ai-server/` (`main.py`, `config.py`, `health.py`, `speech/`, `llm/`, `prompt/`, `session/`, `tests/`)
  - `pbx/`
  - `docs/`
- Added `.env.example` (committed) and `.gitignore` (ignoring `.env`, `node_modules/`, `ai-server/.venv/`, Python caches, and PBX secret files).
- Created a `README.md` skeleton with Phase 0 quick-start instructions.
- Implemented `GET /health` on `ai-server` (`127.0.0.1:8000`) checking Ollama at `OLLAMA_URL/api/tags` and checking whether `OLLAMA_MODEL` (default `llama3.2:3b`) is available.
- Implemented `GET /health` on `backend` (`127.0.0.1:3000`) checking both `ai-server` (`AI_SERVER_URL/health`) and Ollama (`OLLAMA_URL/api/tags`) and reporting `status: "ok"` when all dependencies are up or `"degraded"` when any dependency is unreachable.

## Automated tests and acceptance checks run
- `backend`: `node --test tests/*.test.js` — 5 passed, 0 failed.
- `ai-server`: `.venv/bin/pytest -v` — 4 passed, 0 failed.
- Live startup acceptance check:
  - Started `ai-server` (`uvicorn main:app --host 127.0.0.1 --port 8000`) and `backend` (`node server.js` on `127.0.0.1:3000`).
  - Verified `GET http://127.0.0.1:8000/health` and `GET http://127.0.0.1:3000/health` return HTTP `200` with `status: "degraded"` and `ollama.status: "down"` when Ollama is off.
  - Stopped `ai-server` and verified `GET http://127.0.0.1:3000/health` reports `aiServer.status: "down"` and `ollama.status: "down"`.

## Manual test steps
1. Ensure `.env` exists at the repository root (already created locally from `.env.example`, or run `cp .env.example .env`).
2. Start the AI server in Terminal 1:
   ```bash
   cd ai-server
   .venv/bin/uvicorn main:app --host 127.0.0.1 --port 8000
   ```
3. Start the Backend in Terminal 2:
   ```bash
   cd backend
   npm start
   ```
4. Test with Ollama **off**:
   ```bash
   curl -s http://127.0.0.1:8000/health | python3 -m json.tool
   curl -s http://127.0.0.1:3000/health | python3 -m json.tool
   ```
   Confirm `status` is `"degraded"` and `dependencies.ollama.status` is `"down"`.
5. Start Ollama (`ollama serve`, and pull `ollama pull llama3.2:3b` if not already pulled) and re-run the `curl` commands.
   Confirm `status` is `"ok"`, `dependencies.ollama.status` is `"up"`, and `dependencies.ollama.modelAvailable` is `true` (once `llama3.2:3b` is pulled).
