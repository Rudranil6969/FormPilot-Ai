# Phase 7: Proactive Suggestions

## What was done
- Implemented `ai-server/prompt/builder.py` (`build_suggestion_messages`) and `POST /internal/suggest` in `ai-server/main.py` (authenticated via `X-Internal-Secret`):
  - Supports `validation_error`, `long_idle`, and `repeated_edits` triggers, rejecting sensitive or missing fields.
- Implemented `backend/services/suggestService.js`, `suggest` controller action in `backend/controllers/sessionController.js`, and `POST /api/sessions/:id/suggest` in `backend/routes/sessionRoutes.js`:
  - Protected by bearer session auth, validates trigger and non-sensitive target field, and proxies suggestion requests to `ai-server`.
- Implemented `extension/proactiveMonitor.js`:
  - **Triggers**: `validation_error` (once per distinct error), `long_idle` (default 20 s on an empty required field, cancelled on input/blur), and `repeated_edits` (4+ edits within 15 s).
  - **Guardrails**: per-field cooldown (default 120 s), `"Don't show again"` persisted in `chrome.storage.local` (`suppressedProactiveFields`), global off switch (`proactiveEnabled` / `enabled`), and strict exclusion of sensitive fields.
- Updated `extension/shadowPanel.js`, `extension/content.js`, `extension/background.js`, `extension/manifest.json`, and `extension/popup/` (`popup.html`, `popup.js`):
  - Renders a small dismissible hint chip inside the Shadow DOM without stealing focus or speaking automatically.
  - Added **Explain more**, **Dismiss**, and **Don't show again** actions on the hint chip, plus a **Reset hidden field hints** button in the popup.

## Automated tests and acceptance checks run
- `ai-server`: `.venv/bin/pytest -v` — **16 passed, 0 failed** (`test_suggest.py`: sensitive-field rejection, trigger validation, `POST /internal/suggest`, and offline Ollama 503 mapping).
- `backend`: `npm run test:backend` — **14 passed, 0 failed** (`suggest.test.js`: auth, trigger validation, sensitive-field blocking, and suggestion proxy).
- `extension`: `npm run test:extension` — **13 passed, 0 failed** (`proactiveMonitor.test.js`: single-fire triggers, 20 s idle timer, cooldown, `"don't show again"`, global off switch, sensitive-field block, and non-stealing focus verification).

## Manual test steps
1. Ensure Ollama (`ollama serve`, `llama3.2:3b`), `ai-server`, and `backend` are running, and reload the extension in Chrome.
2. Open `http://127.0.0.1:8080/test-form.html` (or a Google Form):
   - **Validation error**: verify a small dismissible hint appears for a field showing an error, without stealing focus or speaking aloud.
   - **Long idle**: focus an empty required field and wait 20 seconds without typing; verify one hint appears once.
   - **Repeated edits**: rapidly type and edit a non-sensitive field 4+ times within 15 seconds; verify one hint appears and respects cooldown.
   - **Don't show again / Global off**: click **Don't show again** on a hint (or toggle **Proactive hints** off in the popup) and verify hints stop appearing for that field / globally.
   - **Sensitive fields**: focus, edit, or pause on Password / Credit Card / OTP / SSN fields and confirm no proactive hint ever fires.
