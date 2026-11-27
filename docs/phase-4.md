# Phase 4: Voice in the Browser

## What was done
- Implemented `extension/voiceController.js`:
  - Uses the browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) for push-to-talk speech input and `window.speechSynthesis` for spoken replies.
  - Emits live interim and final transcripts, handles `not-allowed` / `service-not-allowed` (denied mic permission), `no-speech`, `audio-capture`, `network`, and unsupported browsers cleanly with clear fallback guidance to text chat.
  - Provides `speak(text)` and `stopSpeaking()` (`speechSynthesis.cancel()`).
- Updated `extension/shadowPanel.js`, `extension/content.js`, and `extension/manifest.json`:
  - Added **Hold / Click to Speak** push-to-talk button, live transcript banner, **Stop Speaking** button, voice error/status indicator, and text input fallback inside the Shadow DOM panel.
  - Displayed a clear privacy notice stating that Chrome speech recognition may send audio to an online Google service while typed chat stays local.
  - When a question is submitted via push-to-talk, the streamed assistant reply is both written in the panel and spoken via `speechSynthesis`.

## Automated tests and acceptance checks run
- `npm run test:extension` — **8 passed, 0 failed**:
  - `voiceController.test.js` (4 tests): unsupported-browser handling, denied microphone permission handling, interim/final transcript + TTS speak/cancel lifecycle, and Shadow DOM rendering of the privacy notice and voice controls.
  - `fieldExtractor.test.js` (4 tests): all passing.
- `npm run test:backend` — **11 passed, 0 failed**.
- `ai-server`: `.venv/bin/pytest -v` — **8 passed, 0 failed**.
- Note: real microphone capture and speaker playback cannot be executed automatically in headless tests and require manual browser verification.

## Manual test steps (microphone & speakers in Chrome)
1. Ensure Ollama (`ollama serve`, `llama3.2:3b`), `ai-server`, and `backend` are running.
2. Reload the unpacked extension in `chrome://extensions` and open `http://127.0.0.1:8080/test-form.html` or a Google Form.
3. Focus a field, open the **FormPilot-AI** panel, and verify the privacy notice about Chrome speech recognition is visible.
4. Click **Hold / Click to Speak**, allow microphone access when Chrome prompts, and ask `"What do I write here?"`.
   Expected: live interim words appear, your final transcript is sent, and the assistant streams a written answer and reads it aloud.
5. Click **Stop Speaking** mid-reply and verify speech stops immediately.
6. Test denied microphone permission (block microphone in Chrome site settings and click Speak) and confirm the panel shows the permission message while text chat still works.
