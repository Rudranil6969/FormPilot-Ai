(function () {
  'use strict';

  if (window.__formPilotContentInitialized) {
    return;
  }
  window.__formPilotContentInitialized = true;

  const extractor = window.FormPilotFieldExtractor;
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

  const panel = shadowPanelApi.createShadowPanel({
    onSendMessage: (userText) => {
      const activeField = latestFields.find((f) => f.fieldId === activeFieldId) || null;
      if (!activeField) {
        panel.addMessage(
          'assistant',
          'Focus a non-sensitive field on the page first. (Local LLM chat connects in Phase 3.)'
        );
        return;
      }
      panel.addMessage(
        'assistant',
        `Detected field "${activeField.label || activeField.fieldId}" (${activeField.type}). Local LLM replies connect in Phase 3; you asked: "${userText}"`
      );
    }
  });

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

  function syncContextToBackground() {
    if (!currentSettings.enabled) return;

    const activeField = latestFields.find((f) => f.fieldId === activeFieldId) || null;
    const activeElement = activeField ? elementByFieldId.get(activeField.fieldId) : null;
    const activeFieldValue =
      currentSettings.sendActiveValue && activeField && activeElement
        ? extractor.readSafeFieldValue(activeElement, activeField)
        : null;

    try {
      chrome.runtime.sendMessage(
        {
          type: 'FORM_CONTEXT_UPDATED',
          payload: {
            pageUrl: window.location.href,
            pageTitle: document.title,
            fields: latestFields,
            activeFieldId,
            activeFieldValue
          }
        },
        () => {
          void chrome.runtime.lastError;
        }
      );
    } catch (_err) {
      // Extension context may reload during development
    }
  }

  function scanAndUpdate() {
    const result = extractor.extractFields(document, { includeMap: true });
    latestFields = result.fields;
    elementByFieldId = result.elementByFieldId;

    if (activeFieldId && !latestFields.some((f) => f.fieldId === activeFieldId)) {
      activeFieldId = null;
    }

    const activeField = latestFields.find((f) => f.fieldId === activeFieldId) || null;
    panel.setContext({ fields: latestFields, activeField });
    syncContextToBackground();
  }

  function scheduleScan() {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
    }
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      scanAndUpdate();
    }, 250);
  }

  function handleFocusOrSelect(event) {
    const matchedId = resolveFieldIdFromTarget(event.target);
    if (!matchedId) return;
    if (matchedId !== activeFieldId) {
      activeFieldId = matchedId;
    }
    const activeField = latestFields.find((f) => f.fieldId === activeFieldId) || null;
    panel.setContext({ fields: latestFields, activeField });
    syncContextToBackground();
  }

  function initObservers() {
    document.addEventListener('focusin', handleFocusOrSelect, true);
    document.addEventListener('click', handleFocusOrSelect, true);
    document.addEventListener('change', scheduleScan, true);

    const observeTarget = document.body || document.documentElement;
    if (observeTarget && typeof MutationObserver === 'function') {
      const observer = new MutationObserver((mutations) => {
        const relevant = mutations.some(
          (m) => !(m.target && m.target.id === shadowPanelApi.HOST_ID)
        );
        if (relevant) {
          scheduleScan();
        }
      });

      observer.observe(observeTarget, {
        childList: true,
        subtree: true,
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
