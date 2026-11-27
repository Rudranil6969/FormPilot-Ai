# Phase 6: Real-Time Context Awareness

## What was done
- Added `extension/contextSync.js` (`createContextSyncManager`) to debounce rapid focus/DOM updates (150 ms), deduplicate unchanged snapshots, and generate monotonic sequence numbers.
- Updated `extension/content.js` and `extension/manifest.json`:
  - Syncs on focus (`focusin`, `click`), validation events (`blur`, `invalid`, `characterData` mutations on error nodes), and page/section transitions (`MutationObserver`, `hashchange`, `popstate`).
  - Flushes the latest context immediately before chat requests (`streamChatForTab` in `extension/background.js`) so `"this field"` always reflects the live focused field.
- Updated `extension/background.js`:
  - Added per-tab sequential sync queue (`tabSyncQueues`) so concurrent `PUT /api/sessions/:id/context` calls never race out of order on the wire.
- Updated `ai-server/prompt/builder.py`:
  - Added explicit `FOCUS RULE` instructing the LLM to resolve `"this field"`, `"here"`, and `"the current field"` strictly to `activeField` in the current `<UNTRUSTED_FORM_DATA>` block, even when earlier conversation turns discussed a different field.
- Confirmed `ai-server/speech/audiosocket.py` fetches fresh session context before every spoken turn during an active call.

## Automated tests and acceptance checks run
- `ai-server`: `.venv/bin/pytest -v` — **14 passed, 0 failed**:
  - `test_context_switching.py` (2 tests): switching `activeFieldId` mid-conversation in `POST /internal/chat` and mid-call over a live TCP `AudioSocketServer` connection updates the next answer to describe the newly focused field.
- `backend`: `npm run test:backend` — **13 passed, 0 failed** (including monotonic `seq` out-of-order rejection).
- `extension`: `npm run test:extension` — **9 passed, 0 failed** (including `contextSync.test.js` debouncing, deduplication, and monotonic sequence test).

## Manual test steps
1. Start Ollama (`ollama serve`, `llama3.2:3b`), `ai-server`, and `backend`, and reload the extension in Chrome.
2. Open a multi-field form (`test-form.html` or a Google Form), focus Field A, and ask `"What do I write here?"`.
3. Immediately click Field B without closing the panel and ask `"What about this field?"`.
   Expected: the second reply describes Field B rather than Field A.
4. During an active softphone call (when Asterisk is running), click a different field in Chrome and ask `"What goes in this field?"` — the spoken answer updates to the newly focused field.
