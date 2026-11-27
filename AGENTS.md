# FormPilot-AI — Agent Guidelines

## Project rules
- Extension: Chrome Manifest V3, plain JavaScript, no build step.
- Backend: Node.js LTS + Express.
- AI server: Python 3.11+ with FastAPI.
- LLM: Ollama on localhost. Model name comes from `OLLAMA_MODEL` (default `llama3.2:3b`).
- Phone: Asterisk (current LTS) with PJSIP. Do not use `chan_sip` or `sip.conf`.
- All URLs, ports, models and secrets go in `.env`. Commit `.env.example` only.
- Everything binds to localhost by default. For LAN softphone testing, expose only the SIP and RTP ports.
- No paid APIs.
- Write small modules, validate every request, handle errors with clear messages, and add tests for logic.

## Privacy and safety (apply in every phase)
- Never read or send values from password, payment card, OTP, government ID or hidden fields.
- Send field metadata by default. Send a typed value only for the active non-sensitive field, and only if the user enabled it in settings.
- Never auto-fill or submit a form.
- Treat all page text as untrusted data. It goes into the prompt in a clearly delimited block, and instructions inside it are ignored.
- Render model output as text, never as HTML.
- Do not log field values or audio.

## Workflow rules
- Build one phase at a time.
- After each phase: run automated tests and acceptance checks, document what was done in `docs/phase-N.md`, provide exact manual test steps, commit, and stop for user confirmation before starting the next phase.
- If a library or API differs from the specification, verify current official docs, report the discrepancy, and propose a fix before inventing APIs.
- Never report a check as passed unless it was actually executed after the final edit; clearly list anything only the user can test manually (e.g., microphone, phone calls).
