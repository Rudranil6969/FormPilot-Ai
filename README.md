# FormPilot-AI

A privacy-first Chrome extension that detects form fields (including Google Forms) and helps users understand what to fill in via text chat, browser voice, and Asterisk phone calls powered by a local Ollama LLM.

## Architecture

```
Form page
  content.js  <->  background.js  <->  backend (Express :3000)  <->  ai-server (FastAPI :8000)  <->  Ollama (:11434)
                                            ^                            ^
Phone / softphone -> Asterisk --------------+ (pairing)                  |
                     Asterisk ------- AudioSocket TCP (:9092) -----------+
```

## Structure

- `extension/` — Chrome Manifest V3 extension (plain JS, no build step)
- `backend/` — Node.js + Express session, context, and API gateway
- `ai-server/` — Python 3.11+ FastAPI service, prompt builder, Ollama client, and AudioSocket server
- `pbx/` — Asterisk PJSIP and AudioSocket dialplan configuration
- `docs/` — Phase documentation and test checklists

## Quick Start (Phase 0: Health Checks)

1. Copy `.env.example` to `.env` and adjust values if needed.
2. Start the AI server:
   ```bash
   cd ai-server
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   uvicorn main:app --host 127.0.0.1 --port 8000
   ```
3. Start the Backend:
   ```bash
   cd backend
   npm install
   npm start
   ```
4. Check health:
   ```bash
   curl http://127.0.0.1:8000/health
   curl http://127.0.0.1:3000/health
   ```
