(function (root) {
  'use strict';

  const HOST_ID = 'formpilot-ai-root';

  const PANEL_STYLES = `
    :host {
      all: initial;
      position: fixed;
      right: 20px;
      bottom: 20px;
      z-index: 2147483647;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #111827;
    }

    * {
      box-sizing: border-box;
    }

    .fp-hidden {
      display: none !important;
    }

    .fp-fab {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 10px 16px;
      border: none;
      border-radius: 999px;
      background: #2563eb;
      color: #ffffff;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      box-shadow: 0 8px 24px rgba(37, 99, 235, 0.35);
      transition: transform 0.15s ease, background 0.15s ease;
    }

    .fp-fab:hover {
      background: #1d4ed8;
      transform: translateY(-1px);
    }

    .fp-panel {
      width: 340px;
      max-width: calc(100vw - 32px);
      max-height: 520px;
      display: flex;
      flex-direction: column;
      background: #ffffff;
      border: 1px solid #e5e7eb;
      border-radius: 14px;
      box-shadow: 0 16px 40px rgba(15, 23, 42, 0.22);
      overflow: hidden;
      margin-bottom: 10px;
    }

    .fp-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 14px;
      background: #1e3a8a;
      color: #ffffff;
    }

    .fp-title {
      font-size: 14px;
      font-weight: 700;
      margin: 0;
    }

    .fp-close {
      background: transparent;
      border: none;
      color: #ffffff;
      font-size: 18px;
      line-height: 1;
      cursor: pointer;
      padding: 2px 6px;
      border-radius: 6px;
    }

    .fp-close:hover {
      background: rgba(255, 255, 255, 0.15);
    }

    .fp-meta {
      padding: 8px 14px;
      font-size: 12px;
      color: #4b5563;
      background: #f8fafc;
      border-bottom: 1px solid #e5e7eb;
    }

    .fp-active-card {
      margin: 10px 14px 0;
      padding: 10px 12px;
      border: 1px solid #dbeafe;
      background: #eff6ff;
      border-radius: 10px;
      font-size: 12px;
    }

    .fp-active-label {
      font-weight: 700;
      color: #1e40af;
      margin-bottom: 4px;
    }

    .fp-active-details {
      color: #374151;
      line-height: 1.4;
    }

    .fp-active-error {
      margin-top: 4px;
      color: #b91c1c;
      font-weight: 600;
    }

    .fp-messages {
      flex: 1;
      min-height: 140px;
      max-height: 220px;
      overflow-y: auto;
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .fp-msg {
      padding: 8px 10px;
      border-radius: 10px;
      font-size: 13px;
      line-height: 1.45;
      white-space: pre-wrap;
      word-break: break-word;
    }

    .fp-msg-assistant {
      background: #f3f4f6;
      color: #111827;
      align-self: flex-start;
    }

    .fp-msg-user {
      background: #2563eb;
      color: #ffffff;
      align-self: flex-end;
    }

    .fp-msg-error {
      background: #fef2f2;
      color: #991b1b;
      border: 1px solid #fecaca;
      align-self: flex-start;
    }

    .fp-form {
      display: flex;
      gap: 8px;
      padding: 10px 14px 12px;
      border-top: 1px solid #e5e7eb;
      background: #ffffff;
    }

    .fp-input {
      flex: 1;
      border: 1px solid #d1d5db;
      border-radius: 8px;
      padding: 8px 10px;
      font-size: 13px;
      font-family: inherit;
      color: #111827;
      background: #ffffff;
    }

    .fp-input:focus {
      outline: 2px solid #93c5fd;
      border-color: #2563eb;
    }

    .fp-send {
      border: none;
      border-radius: 8px;
      padding: 8px 12px;
      background: #2563eb;
      color: #ffffff;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }

    .fp-send:hover {
      background: #1d4ed8;
    }

    .fp-voice-bar {
      padding: 8px 14px 4px;
      border-top: 1px solid #e5e7eb;
      background: #f8fafc;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .fp-voice-actions {
      display: flex;
      gap: 6px;
      align-items: center;
    }

    .fp-voice-btn {
      flex: 1;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: 6px 10px;
      background: #ffffff;
      color: #0f172a;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }

    .fp-voice-btn:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }

    .fp-voice-btn-listening {
      background: #dc2626;
      border-color: #dc2626;
      color: #ffffff;
    }

    .fp-stop-speak {
      border: 1px solid #fecaca;
      border-radius: 8px;
      padding: 6px 10px;
      background: #fef2f2;
      color: #991b1b;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }

    .fp-transcript {
      font-size: 12px;
      color: #1e40af;
      font-style: italic;
      min-height: 16px;
    }

    .fp-voice-status {
      font-size: 11px;
      color: #475569;
    }

    .fp-voice-status-error {
      color: #b91c1c;
      font-weight: 600;
    }

    .fp-privacy-note {
      font-size: 10.5px;
      line-height: 1.35;
      color: #64748b;
    }

    .fp-pair-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 6px 14px;
      background: #f8fafc;
      border-bottom: 1px solid #e5e7eb;
      font-size: 12px;
    }

    .fp-pair-btn {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 4px 8px;
      background: #ffffff;
      color: #1e3a8a;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
    }

    .fp-pair-code {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-weight: 700;
      color: #166534;
    }

    .fp-hint-chip {
      width: 300px;
      max-width: calc(100vw - 32px);
      margin-bottom: 10px;
      padding: 10px 12px;
      background: #ffffff;
      border: 1px solid #bfdbfe;
      border-left: 4px solid #2563eb;
      border-radius: 10px;
      box-shadow: 0 10px 26px rgba(15, 23, 42, 0.16);
      font-size: 12px;
      color: #1e293b;
    }

    .fp-hint-title {
      font-weight: 700;
      color: #1e3a8a;
      margin-bottom: 4px;
    }

    .fp-hint-body {
      line-height: 1.4;
      color: #334155;
      margin-bottom: 8px;
    }

    .fp-hint-actions {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
    }

    .fp-hint-btn {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 4px 8px;
      background: #f8fafc;
      color: #0f172a;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
    }

    .fp-hint-btn-primary {
      background: #2563eb;
      border-color: #2563eb;
      color: #ffffff;
    }
  `;

  function createShadowPanel({
    onSendMessage,
    onVoiceStart,
    onVoiceStop,
    onStopSpeaking,
    onPairPhone,
    privacyNotice
  } = {}) {
    const existing = document.getElementById(HOST_ID);
    if (existing) {
      existing.remove();
    }

    const host = document.createElement('div');
    host.id = HOST_ID;
    const shadow = host.attachShadow({ mode: 'closed' });

    const styleEl = document.createElement('style');
    styleEl.textContent = PANEL_STYLES;

    const panel = document.createElement('section');
    panel.className = 'fp-panel fp-hidden';
    panel.setAttribute('aria-label', 'FormPilot-AI Assistant');

    const header = document.createElement('header');
    header.className = 'fp-header';

    const title = document.createElement('h2');
    title.className = 'fp-title';
    title.textContent = 'FormPilot-AI';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'fp-close';
    closeBtn.setAttribute('aria-label', 'Close FormPilot-AI panel');
    closeBtn.textContent = '×';

    header.append(title, closeBtn);

    const metaBar = document.createElement('div');
    metaBar.className = 'fp-meta';
    metaBar.textContent = 'Scanning form fields...';

    const pairRow = document.createElement('div');
    pairRow.className = 'fp-pair-row';

    const pairStatus = document.createElement('span');
    pairStatus.className = 'fp-pair-code';
    pairStatus.textContent = 'Phone: not paired';

    const pairBtn = document.createElement('button');
    pairBtn.type = 'button';
    pairBtn.className = 'fp-pair-btn';
    pairBtn.textContent = 'Get Phone Code';

    pairRow.append(pairStatus, pairBtn);

    const activeCard = document.createElement('div');
    activeCard.className = 'fp-active-card';

    const activeLabel = document.createElement('div');
    activeLabel.className = 'fp-active-label';
    activeLabel.textContent = 'No field focused yet';

    const activeDetails = document.createElement('div');
    activeDetails.className = 'fp-active-details';
    activeDetails.textContent = 'Click or focus a form field to inspect it.';

    const activeError = document.createElement('div');
    activeError.className = 'fp-active-error fp-hidden';

    activeCard.append(activeLabel, activeDetails, activeError);

    const messages = document.createElement('div');
    messages.className = 'fp-messages';
    messages.setAttribute('role', 'log');
    messages.setAttribute('aria-live', 'polite');

    const form = document.createElement('form');
    form.className = 'fp-form';

    const voiceBar = document.createElement('div');
    voiceBar.className = 'fp-voice-bar';

    const voiceActions = document.createElement('div');
    voiceActions.className = 'fp-voice-actions';

    const pttBtn = document.createElement('button');
    pttBtn.type = 'button';
    pttBtn.className = 'fp-voice-btn';
    pttBtn.textContent = 'Hold / Click to Speak';

    const stopSpeakBtn = document.createElement('button');
    stopSpeakBtn.type = 'button';
    stopSpeakBtn.className = 'fp-stop-speak fp-hidden';
    stopSpeakBtn.textContent = 'Stop Speaking';

    voiceActions.append(pttBtn, stopSpeakBtn);

    const transcriptEl = document.createElement('div');
    transcriptEl.className = 'fp-transcript fp-hidden';

    const voiceStatusEl = document.createElement('div');
    voiceStatusEl.className = 'fp-voice-status fp-hidden';

    const privacyNoteEl = document.createElement('div');
    privacyNoteEl.className = 'fp-privacy-note';
    privacyNoteEl.textContent =
      privacyNotice ||
      'Note: Chrome speech recognition may send audio to an online Google service. Text chat stays local.';

    voiceBar.append(voiceActions, transcriptEl, voiceStatusEl, privacyNoteEl);

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'fp-input';
    input.placeholder = 'Ask about the focused field...';
    input.setAttribute('aria-label', 'Ask FormPilot-AI');

    const sendBtn = document.createElement('button');
    sendBtn.type = 'submit';
    sendBtn.className = 'fp-send';
    sendBtn.textContent = 'Ask';

    form.append(input, sendBtn);
    panel.append(header, metaBar, pairRow, activeCard, messages, voiceBar, form);

    const fab = document.createElement('button');
    fab.type = 'button';
    fab.className = 'fp-fab';
    fab.setAttribute('aria-expanded', 'false');
    fab.textContent = 'FormPilot-AI';

    const hintChip = document.createElement('aside');
    hintChip.className = 'fp-hint-chip fp-hidden';
    hintChip.setAttribute('role', 'status');
    hintChip.setAttribute('aria-live', 'polite');

    const hintTitle = document.createElement('div');
    hintTitle.className = 'fp-hint-title';

    const hintBody = document.createElement('div');
    hintBody.className = 'fp-hint-body';

    const hintActions = document.createElement('div');
    hintActions.className = 'fp-hint-actions';

    const hintAskBtn = document.createElement('button');
    hintAskBtn.type = 'button';
    hintAskBtn.className = 'fp-hint-btn fp-hint-btn-primary';
    hintAskBtn.textContent = 'Explain more';

    const hintDismissBtn = document.createElement('button');
    hintDismissBtn.type = 'button';
    hintDismissBtn.className = 'fp-hint-btn';
    hintDismissBtn.textContent = 'Dismiss';

    const hintNeverBtn = document.createElement('button');
    hintNeverBtn.type = 'button';
    hintNeverBtn.className = 'fp-hint-btn';
    hintNeverBtn.textContent = "Don't show again";

    hintActions.append(hintAskBtn, hintDismissBtn, hintNeverBtn);
    hintChip.append(hintTitle, hintBody, hintActions);

    shadow.append(styleEl, panel, hintChip, fab);
    (document.documentElement || document.body).appendChild(host);

    let isOpen = false;
    let isEnabled = true;
    let voiceListening = false;
    let holdTimer = null;
    let isHoldMode = false;
    let startedOnPointerDown = false;

    function setVoiceState({ recognitionSupported, isListening, isSpeaking } = {}) {
      voiceListening = Boolean(isListening);
      if (recognitionSupported === false) {
        pttBtn.disabled = true;
        pttBtn.textContent = 'Voice Unsupported (Use Text)';
        pttBtn.classList.remove('fp-voice-btn-listening');
      } else if (voiceListening) {
        pttBtn.disabled = false;
        pttBtn.textContent = 'Listening... (Click to Stop)';
        pttBtn.classList.add('fp-voice-btn-listening');
      } else {
        pttBtn.disabled = false;
        pttBtn.textContent = 'Hold / Click to Speak';
        pttBtn.classList.remove('fp-voice-btn-listening');
      }

      if (isSpeaking) {
        stopSpeakBtn.classList.remove('fp-hidden');
      } else {
        stopSpeakBtn.classList.add('fp-hidden');
      }
    }

    function setLiveTranscript(text) {
      const clean = String(text || '').trim();
      if (!clean) {
        transcriptEl.textContent = '';
        transcriptEl.classList.add('fp-hidden');
      } else {
        transcriptEl.textContent = `Heard: "${clean}"`;
        transcriptEl.classList.remove('fp-hidden');
      }
    }

    function setVoiceStatus(message, isError = false) {
      const clean = String(message || '').trim();
      if (!clean) {
        voiceStatusEl.textContent = '';
        voiceStatusEl.classList.add('fp-hidden');
        voiceStatusEl.classList.remove('fp-voice-status-error');
      } else {
        voiceStatusEl.textContent = clean;
        voiceStatusEl.classList.remove('fp-hidden');
        voiceStatusEl.classList.toggle('fp-voice-status-error', Boolean(isError));
      }
    }

    pttBtn.addEventListener('pointerdown', () => {
      if (pttBtn.disabled || voiceListening) return;
      isHoldMode = false;
      startedOnPointerDown = true;
      holdTimer = setTimeout(() => {
        isHoldMode = true;
      }, 350);
      if (typeof onVoiceStart === 'function') {
        onVoiceStart();
      }
    });

    pttBtn.addEventListener('pointerup', () => {
      if (holdTimer) {
        clearTimeout(holdTimer);
        holdTimer = null;
      }
      if (isHoldMode && voiceListening && typeof onVoiceStop === 'function') {
        isHoldMode = false;
        startedOnPointerDown = false;
        onVoiceStop();
      }
    });

    pttBtn.addEventListener('click', () => {
      if (pttBtn.disabled) return;
      if (startedOnPointerDown) {
        startedOnPointerDown = false;
        return;
      }
      if (voiceListening && typeof onVoiceStop === 'function') {
        onVoiceStop();
      } else if (!voiceListening && typeof onVoiceStart === 'function') {
        onVoiceStart();
      }
    });

    stopSpeakBtn.addEventListener('click', () => {
      if (typeof onStopSpeaking === 'function') {
        onStopSpeaking();
      }
    });

    pairBtn.addEventListener('click', () => {
      if (typeof onPairPhone === 'function') {
        pairStatus.textContent = 'Generating code...';
        onPairPhone();
      }
    });

    function setPairStatus(text) {
      pairStatus.textContent = String(text || 'Phone: not paired');
    }

    let hintHandlers = null;

    function hideHint() {
      hintChip.classList.add('fp-hidden');
      hintTitle.textContent = '';
      hintBody.textContent = '';
      hintHandlers = null;
    }

    function showHint({ titleText, bodyText, onAskMore, onDismiss, onDontShowAgain } = {}) {
      if (!isEnabled) return;
      hintTitle.textContent = String(titleText || 'Field tip');
      hintBody.textContent = String(bodyText || '');
      hintHandlers = { onAskMore, onDismiss, onDontShowAgain };
      hintChip.classList.remove('fp-hidden');
    }

    hintAskBtn.addEventListener('click', () => {
      const cb = hintHandlers?.onAskMore;
      hideHint();
      open();
      if (typeof cb === 'function') cb();
    });

    hintDismissBtn.addEventListener('click', () => {
      const cb = hintHandlers?.onDismiss;
      hideHint();
      if (typeof cb === 'function') cb();
    });

    hintNeverBtn.addEventListener('click', () => {
      const cb = hintHandlers?.onDontShowAgain;
      hideHint();
      if (typeof cb === 'function') cb();
    });

    function addMessage(role, text) {
      const bubble = document.createElement('div');
      const roleClass =
        role === 'user'
          ? 'fp-msg-user'
          : role === 'error'
            ? 'fp-msg-error'
            : 'fp-msg-assistant';
      bubble.className = `fp-msg ${roleClass}`;
      bubble.textContent = String(text || '');
      messages.appendChild(bubble);
      messages.scrollTop = messages.scrollHeight;
      return bubble;
    }

    function setBusy(busy) {
      sendBtn.disabled = Boolean(busy);
      sendBtn.textContent = busy ? '...' : 'Ask';
    }

    function startStreamingAssistantMessage() {
      const bubble = addMessage('assistant', '');
      bubble.textContent = 'Thinking...';
      let started = false;

      return {
        appendToken(token) {
          if (!started) {
            bubble.textContent = '';
            started = true;
          }
          bubble.textContent += String(token || '');
          messages.scrollTop = messages.scrollHeight;
        },
        finish(fallbackText = '') {
          if (!started) {
            bubble.textContent = fallbackText || '(No response received)';
          }
          setBusy(false);
        },
        fail(errorMessage) {
          bubble.className = 'fp-msg fp-msg-error';
          bubble.textContent = String(errorMessage || 'Unable to get a response.');
          setBusy(false);
        }
      };
    }

    function open() {
      if (!isEnabled) return;
      isOpen = true;
      panel.classList.remove('fp-hidden');
      fab.setAttribute('aria-expanded', 'true');
    }

    function close() {
      isOpen = false;
      panel.classList.add('fp-hidden');
      fab.setAttribute('aria-expanded', 'false');
    }

    function setEnabled(enabled) {
      isEnabled = Boolean(enabled);
      if (isEnabled) {
        host.classList.remove('fp-hidden');
        fab.classList.remove('fp-hidden');
      } else {
        close();
        host.classList.add('fp-hidden');
      }
    }

    function setContext({ fields = [], activeField = null } = {}) {
      metaBar.textContent = `${fields.length} non-sensitive field${fields.length === 1 ? '' : 's'} detected`;

      if (!activeField) {
        activeLabel.textContent = 'No field focused';
        activeDetails.textContent =
          fields.length > 0
            ? 'Focus any non-sensitive form field to see its metadata.'
            : 'No non-sensitive fields detected on this page yet.';
        activeError.textContent = '';
        activeError.classList.add('fp-hidden');
        return;
      }

      const reqBadge = activeField.required ? ' (required)' : '';
      activeLabel.textContent = `${activeField.label || activeField.fieldId}${reqBadge}`;

      const detailParts = [`Type: ${activeField.type}`];
      if (activeField.instructions) {
        detailParts.push(`Instructions: ${activeField.instructions}`);
      }
      if (Array.isArray(activeField.options) && activeField.options.length > 0) {
        detailParts.push(`Options: ${activeField.options.slice(0, 6).join(', ')}`);
      }
      activeDetails.textContent = detailParts.join(' • ');

      if (activeField.error) {
        activeError.textContent = `Error: ${activeField.error}`;
        activeError.classList.remove('fp-hidden');
      } else {
        activeError.textContent = '';
        activeError.classList.add('fp-hidden');
      }
    }

    fab.addEventListener('click', () => {
      if (isOpen) {
        close();
      } else {
        open();
      }
    });

    closeBtn.addEventListener('click', close);

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      addMessage('user', text);
      if (typeof onSendMessage === 'function') {
        onSendMessage(text);
      }
    });

    addMessage(
      'assistant',
      'Hi! Focus any form field and I will help explain what information belongs there.'
    );

    return {
      host,
      open,
      close,
      setEnabled,
      setContext,
      addMessage,
      setBusy,
      startStreamingAssistantMessage,
      setVoiceState,
      setLiveTranscript,
      setVoiceStatus,
      setPairStatus,
      showHint,
      hideHint,
      destroy: () => host.remove()
    };
  }

  root.FormPilotShadowPanel = { createShadowPanel, HOST_ID };
})(typeof globalThis !== 'undefined' ? globalThis : this);
