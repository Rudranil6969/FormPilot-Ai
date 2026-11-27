(function () {
  'use strict';

  if (window.__formPilotContentInitialized) {
    return;
  }
  window.__formPilotContentInitialized = true;

  const extractor = window.FormPilotFieldExtractor;
  const contextSyncApi = window.FormPilotContextSync;
  const voiceApi = window.FormPilotVoiceController;
  const shadowPanelApi = window.FormPilotShadowPanel;

  if (!extractor || !shadowPanelApi) {
    return;
  }

  const DEFAULT_SETTINGS = {
    enabled: true,
    sendActiveValue: false,
    proactiveEnabled: true
  };

  let currentSettings = { ...DEFAULT_SETTINGS };
  let latestFields = [];
  let elementByFieldId = new Map();
  let activeFieldId = null;
  let debounceTimer = null;

  function buildContextSnapshot() {
    const activeField = latestFields.find((f) => f.fieldId === activeFieldId) || null;
    const activeElement = activeField ? elementByFieldId.get(activeField.fieldId) : null;
    const activeFieldValue =
      currentSettings.sendActiveValue && activeField && activeElement
        ? extractor.readSafeFieldValue(activeElement, activeField)
        : null;

    return {
      pageUrl: window.location.href,
      pageTitle: document.title,
      fields: latestFields,
      activeFieldId,
      activeFieldValue
    };
  }

  let activeChatPort = null;
  let voiceController = null;

  function sendChatQuestion(userText, { speakReply = false } = {}) {
    if (activeChatPort) {
      try {
        activeChatPort.disconnect();
      } catch (_err) {
        // Ignore
      }
      activeChatPort = null;
    }

    panel.setBusy(true);
    const streamHandle = panel.startStreamingAssistantMessage();

    let port;
    try {
      port = chrome.runtime.connect({ name: 'formpilot-chat' });
    } catch (_err) {
      streamHandle.fail('Extension connection unavailable. Reload the page and try again.');
      return;
    }

    activeChatPort = port;
    let completed = false;
    let collectedReply = '';

    port.onMessage.addListener((msg) => {
      if (!msg || typeof msg.type !== 'string') return;
      if (msg.type === 'CHAT_TOKEN') {
        collectedReply += String(msg.text || '');
        streamHandle.appendToken(msg.text);
      } else if (msg.type === 'CHAT_DONE') {
        completed = true;
        streamHandle.finish();
        port.disconnect();
        if (activeChatPort === port) activeChatPort = null;
        if (speakReply && voiceController && collectedReply.trim()) {
          voiceController.speak(collectedReply);
        }
      } else if (msg.type === 'CHAT_ERROR') {
        completed = true;
        streamHandle.fail(msg.error);
        port.disconnect();
        if (activeChatPort === port) activeChatPort = null;
      }
    });

    port.onDisconnect.addListener(() => {
      if (activeChatPort === port) activeChatPort = null;
      if (!completed) {
        streamHandle.fail('Connection closed before response finished.');
      }
    });

    port.postMessage({
      type: 'CHAT_SEND',
      payload: {
        message: userText,
        contextSnapshot: buildContextSnapshot()
      }
    });
  }

  const panel = shadowPanelApi.createShadowPanel({
    privacyNotice: voiceApi ? voiceApi.PRIVACY_NOTICE : undefined,
    onSendMessage: (userText) => {
      sendChatQuestion(userText, { speakReply: false });
    },
    onVoiceStart: () => {
      if (voiceController) {
        voiceController.startListening();
      }
    },
    onVoiceStop: () => {
      if (voiceController) {
        voiceController.stopListening();
      }
    },
    onStopSpeaking: () => {
      if (voiceController) {
        voiceController.stopSpeaking();
      }
    },
    onPairPhone: () => {
      chrome.runtime.sendMessage(
        {
          type: 'REQUEST_PAIR_CODE',
          payload: { contextSnapshot: buildContextSnapshot() }
        },
        (res) => {
          if (chrome.runtime.lastError || !res || !res.ok) {
            panel.setPairStatus(res?.error || 'Pairing failed');
            return;
          }
          panel.setPairStatus(`Call code: ${res.code} (10m)`);
        }
      );
    }
  });

  if (voiceApi) {
    voiceController = voiceApi.createVoiceController({
      win: window,
      onStateChange: (voiceState) => {
        panel.setVoiceState(voiceState);
      },
      onTranscript: (text) => {
        panel.setLiveTranscript(text);
      },
      onStatusMessage: (msg, isError) => {
        panel.setVoiceStatus(msg, isError);
      },
      onFinalTranscript: (finalText) => {
        panel.addMessage('user', finalText);
        sendChatQuestion(finalText, { speakReply: true });
      }
    });
  }

  function resolveFieldIdFromTarget(target) {
    if (!target || target.nodeType !== 1) return null;

    for (const [fieldId, el] of elementByFieldId.entries()) {
      if (el === target || (el.contains && el.contains(target))) {
        return fieldId;
      }
    }

    const listItem = target.closest ? target.closest('[role="listitem"]') : null;
    if (listItem) {
      for (const [fieldId, el] of elementByFieldId.entries()) {
        if (listItem.contains(el) || el === listItem) {
          return fieldId;
        }
      }
    }

    return null;
  }

  function sendContextPayload(payload) {
    if (!currentSettings.enabled) return;
    try {
      chrome.runtime.sendMessage(
        {
          type: 'FORM_CONTEXT_UPDATED',
          payload
        },
        () => {
          void chrome.runtime.lastError;
        }
      );
    } catch (_err) {
      // Extension context may reload during development
    }
  }

  const contextSync = contextSyncApi
    ? contextSyncApi.createContextSyncManager({
        debounceMs: 150,
        buildSnapshot: buildContextSnapshot,
        sendUpdate: sendContextPayload
      })
    : null;

  function syncContextToBackground({ immediate = false } = {}) {
    if (!currentSettings.enabled) return;
    if (contextSync) {
      contextSync.schedule({ immediate });
    } else {
      sendContextPayload(buildContextSnapshot());
    }
  }

  function scanAndUpdate({ immediateSync = false } = {}) {
    const result = extractor.extractFields(document, { includeMap: true });
    latestFields = result.fields;
    elementByFieldId = result.elementByFieldId;

    if (activeFieldId && !latestFields.some((f) => f.fieldId === activeFieldId)) {
      activeFieldId = null;
    }

    const activeField = latestFields.find((f) => f.fieldId === activeFieldId) || null;
    panel.setContext({ fields: latestFields, activeField });
    syncContextToBackground({ immediate: immediateSync });
  }

  function scheduleScan() {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
    }
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      scanAndUpdate();
    }, 200);
  }

  function handleFocusOrSelect(event) {
    const matchedId = resolveFieldIdFromTarget(event.target);
    if (!matchedId) return;
    const changed = matchedId !== activeFieldId;
    if (changed) {
      activeFieldId = matchedId;
    }
    const activeField = latestFields.find((f) => f.fieldId === activeFieldId) || null;
    panel.setContext({ fields: latestFields, activeField });
    syncContextToBackground({ immediate: false });
  }

  function initObservers() {
    document.addEventListener('focusin', handleFocusOrSelect, true);
    document.addEventListener('click', handleFocusOrSelect, true);
    document.addEventListener('blur', scheduleScan, true);
    document.addEventListener('invalid', scheduleScan, true);
    document.addEventListener('change', scheduleScan, true);
    window.addEventListener('hashchange', scheduleScan);
    window.addEventListener('popstate', scheduleScan);

    const observeTarget = document.body || document.documentElement;
    if (observeTarget && typeof MutationObserver === 'function') {
      const observer = new MutationObserver((mutations) => {
        const relevant = mutations.some((m) => {
          const targetEl = m.target && m.target.nodeType === 3 ? m.target.parentElement : m.target;
          if (!targetEl) return false;
          if (targetEl.id === shadowPanelApi.HOST_ID) return false;
          if (targetEl.closest && targetEl.closest(`#${shadowPanelApi.HOST_ID}`)) return false;
          return true;
        });
        if (relevant) {
          scheduleScan();
        }
      });

      observer.observe(observeTarget, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['aria-invalid', 'aria-errormessage', 'hidden', 'style']
      });
    }
  }

  function applySettings(next) {
    currentSettings = {
      enabled: next.enabled !== false,
      sendActiveValue: Boolean(next.sendActiveValue),
      proactiveEnabled: next.proactiveEnabled !== false
    };
    panel.setEnabled(currentSettings.enabled);
    if (currentSettings.enabled) {
      scanAndUpdate();
    }
  }

  chrome.storage.local.get(DEFAULT_SETTINGS, (stored) => {
    applySettings(stored || DEFAULT_SETTINGS);
    initObservers();
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    const updated = { ...currentSettings };
    if (changes.enabled) updated.enabled = changes.enabled.newValue;
    if (changes.sendActiveValue) updated.sendActiveValue = changes.sendActiveValue.newValue;
    if (changes.proactiveEnabled) updated.proactiveEnabled = changes.proactiveEnabled.newValue;
    applySettings(updated);
  });
})();
