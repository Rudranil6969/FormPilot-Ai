'use strict';

const DEFAULT_SETTINGS = {
  enabled: true,
  sendActiveValue: false,
  proactiveEnabled: true,
  backendUrl: 'http://127.0.0.1:3000'
};

const tabSummaries = new Map();

function isAllowedLocalBackendUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    );
  } catch (_err) {
    return false;
  }
}

async function getSettings() {
  const stored = await chrome.storage.local.get(DEFAULT_SETTINGS);
  return {
    enabled: stored.enabled !== false,
    sendActiveValue: Boolean(stored.sendActiveValue),
    proactiveEnabled: stored.proactiveEnabled !== false,
    backendUrl: isAllowedLocalBackendUrl(stored.backendUrl)
      ? stored.backendUrl.replace(/\/+$/, '')
      : DEFAULT_SETTINGS.backendUrl
  };
}

async function fetchBackendHealth() {
  const settings = await getSettings();
  const url = `${settings.backendUrl}/health`;

  try {
    const response = await fetch(url, {
      method: 'GET',
      signal: AbortSignal.timeout(2500)
    });
    if (!response.ok) {
      return { ok: false, error: `HTTP ${response.status}` };
    }
    const health = await response.json();
    return { ok: true, health };
  } catch (err) {
    return {
      ok: false,
      error: err?.message || 'Unable to reach backend'
    };
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(DEFAULT_SETTINGS, (existing) => {
    chrome.storage.local.set({ ...DEFAULT_SETTINGS, ...existing });
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== 'string') {
    return false;
  }

  if (message.type === 'GET_BACKEND_HEALTH') {
    fetchBackendHealth().then(sendResponse);
    return true;
  }

  if (message.type === 'FORM_CONTEXT_UPDATED') {
    const tabId = sender?.tab?.id ?? 'unknown';
    const fields = Array.isArray(message.payload?.fields) ? message.payload.fields : [];
    tabSummaries.set(tabId, {
      pageUrl: message.payload?.pageUrl || '',
      fieldCount: fields.length,
      activeFieldId: message.payload?.activeFieldId || null,
      updatedAt: Date.now()
    });
    sendResponse({ ok: true, fieldCount: fields.length });
    return false;
  }

  if (message.type === 'GET_TAB_SUMMARY') {
    const summary = tabSummaries.get(message.tabId) || null;
    sendResponse({ ok: true, summary });
    return false;
  }

  return false;
});
