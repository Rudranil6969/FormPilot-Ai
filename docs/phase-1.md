# Phase 1: Browser Extension

## What was done
- Created `extension/manifest.json` (Chrome Manifest V3, plain JS, no build step) with minimal `storage` permission and host permissions scoped to `https://docs.google.com/forms/*`, `http://127.0.0.1/*`, and `http://localhost/*`.
- Generated valid PNG icons in `extension/icons/` (`icon16.png`, `icon48.png`, `icon128.png`).
- Implemented `extension/fieldExtractor.js`:
  - Extracts standard HTML fields (`input`, `textarea`, `select`, grouped `radio`/`checkbox`) using `<label>`, `aria-label`, `aria-labelledby`, `aria-describedby`, `aria-errormessage`, placeholder, required state, and nearby instructions/errors.
  - Extracts Google Forms custom ARIA questions using roles (`listitem`, `heading`, `radio`, `checkbox`, `listbox`, `textbox`) rather than generated class names.
  - Strictly excludes sensitive and hidden fields (passwords, `type="hidden"`, payment cards/`cc-*`, OTP/`one-time-code`, government IDs like SSN/passport/Aadhaar/tax ID) and refuses to read values from sensitive or hidden controls.
- Implemented `extension/shadowPanel.js`:
  - Renders the floating toggle button and assistant panel inside a closed Shadow DOM (`#formpilot-ai-root`) so host page CSS cannot break it and page scripts cannot inspect it.
  - Renders all text via `textContent` (never `innerHTML`).
- Implemented `extension/content.js`:
  - Scans fields on load, uses a debounced `MutationObserver` (250 ms) for dynamic fields, section changes, and validation errors, tracks focused/clicked fields, and syncs metadata (plus active non-sensitive field value only when explicitly enabled in settings) to `background.js`.
- Implemented `extension/background.js` and `extension/popup/` (`popup.html`, `popup.css`, `popup.js`):
  - On/off switch, backend `/health` status display, opt-in toggle for sending active field value, proactive hints toggle, and localhost-only backend URL setting.
- Added saved HTML test fixture (`extension/tests/fixtures/test-form.html`) and automated DOM tests (`extension/tests/fieldExtractor.test.js`).

## Automated tests and acceptance checks run
- `node --test extension/tests/*.test.js` — **4 passed, 0 failed**:
  - Standard HTML and Google Forms ARIA field detection (`12` non-sensitive fields matched with accurate labels, types, options, instructions, required flags, and errors).
  - Exclusion of all `7` sensitive/hidden fixture fields (`csrf_token`, `fbzx`, password, credit card, OTP, SSN, passport).
  - `readSafeFieldValue` blocks reading values from sensitive/hidden inputs.
  - `shadowPanel` mounts in Shadow DOM and renders `<img onerror=...>` payloads strictly as plain text.
- Syntax checked `fieldExtractor.js`, `shadowPanel.js`, `content.js`, `background.js`, `popup/popup.js` with `node -c`, and validated `extension/manifest.json` JSON.

## Manual test steps (user verification required in Chrome)
1. Open Chrome and navigate to `chrome://extensions`.
2. Enable **Developer mode** (top right) and click **Load unpacked**, selecting the `extension/` folder inside this repo.
3. Verify the extension loads with no manifest/icon errors.
4. Click the **FormPilot-AI** toolbar icon to open the popup:
   - Toggle the extension On/Off switch and confirm the floating `FormPilot-AI` button disappears/reappears on form pages.
   - Start the backend (`cd backend && npm start`) and click **Refresh status** in the popup to confirm it displays `Degraded` (if Ollama is off) or `Ready` (if AI server + Ollama are running).
5. Test on the saved HTML fixture via localhost:
   ```bash
   python3 -m http.server 8080 --bind 127.0.0.1 --directory extension/tests/fixtures
   ```
   Open `http://127.0.0.1:8080/test-form.html` in Chrome, click the floating **FormPilot-AI** button, focus different fields, and verify `12 non-sensitive fields detected` (and that password, card, OTP, SSN, passport, and hidden fields do not appear).
6. Test on a real **Google Form** (`https://docs.google.com/forms/...`):
   - Open any multi-section Google Form with short answer, paragraph, multiple choice, checkboxes, and dropdown questions.
   - Verify every visible question is detected with the right label and type, section changes update the count, and clicking a question focuses it in the panel.
