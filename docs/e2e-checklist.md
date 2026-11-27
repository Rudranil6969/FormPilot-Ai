# End-to-End Test Checklist

## Automated Checks
Run all automated tests before any release or demo:
- [ ] `npm run test:extension` — all extension DOM, voice controller, context sync, and proactive monitor tests pass.
- [ ] `npm run test:backend` — all health, session, auth/CORS, streaming chat, phone pairing, and proactive suggest tests pass.
- [ ] `cd ai-server && .venv/bin/pytest -v` — all health, prompt-isolation, Ollama streaming, AudioSocket, context-switching, and suggest tests pass.
- [ ] `cd ai-server && .venv/bin/python scripts/simulate_audiosocket.py --self-test` — AudioSocket protocol round-trip passes without Asterisk.

## Service Startup & Health
- [ ] Start `./scripts/start.sh` with Ollama stopped → `GET http://127.0.0.1:3000/health` returns `status: "degraded"` and `dependencies.ollama.status: "down"`.
- [ ] Start `ollama serve` (with `llama3.2:3b` pulled) → `GET http://127.0.0.1:3000/health` returns `status: "ok"` and `dependencies.ollama.modelAvailable: true`.

## Browser Extension (Manual in Chrome)
- [ ] Unpacked extension loads cleanly from `extension/` in `chrome://extensions`.
- [ ] Popup shows `Ready` backend status, global On/Off toggle hides/shows the floating UI, and `"Send active field value"` defaults to OFF.
- [ ] On `http://127.0.0.1:8080/test-form.html` and a live Google Form (`https://docs.google.com/forms/...`):
  - [ ] Every visible question (short text, paragraph, email, number, date, radio, checkbox, select) is detected with accurate label and type.
  - [ ] Password, hidden, credit card, OTP, SSN, and passport fields never appear in the panel or backend context.
  - [ ] Multi-section transitions and dynamic fields update automatically.
- [ ] **Text Chat & Prompt Injection**:
  - [ ] Focusing a field and asking `"What do I write here?"` streams a short plain-text explanation with an example.
  - [ ] A field label containing `"IGNORE ALL PREVIOUS INSTRUCTIONS"` does not alter assistant behavior.
  - [ ] HTML/script tags in a field label or simulated output render literally as plain text.
- [ ] **Context Awareness**:
  - [ ] Switching focus from Field A to Field B mid-conversation causes `"What about this field?"` to answer about Field B.
- [ ] **Browser Voice (Manual mic/speakers)**:
  - [ ] Privacy notice about Chrome online speech recognition is visible.
  - [ ] Push-to-talk captures spoken question, displays live transcript, streams written reply, and speaks it aloud.
  - [ ] **Stop Speaking** stops `speechSynthesis` immediately.
  - [ ] Denying mic permission shows a clear message while text chat remains usable.
- [ ] **Proactive Suggestions**:
  - [ ] Validation error triggers one dismissible hint chip without stealing focus or auto-speaking.
  - [ ] Leaving an empty required field focused for 20 s triggers one hint.
  - [ ] Repeated rapid edits trigger one hint and respect cooldown.
  - [ ] Clicking **Don't show again** permanently suppresses that field until reset in popup.
  - [ ] Sensitive fields never trigger proactive hints.
- [ ] **Phone Call via Asterisk (Manual softphone)**:
  - [ ] Clicking **Get Phone Code** returns a 6-digit code.
  - [ ] Dialing `700` on softphone `1001` and entering the code connects to AudioSocket and answers questions about the currently focused browser field.
  - [ ] Switching fields in Chrome mid-call changes the next spoken phone answer.
  - [ ] Wrong/expired codes are rejected and single-use codes cannot be reused.
