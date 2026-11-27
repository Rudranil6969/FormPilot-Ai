'use strict';

const DEFAULT_SETTINGS = {
  enabled: true,
  sendActiveValue: false,
  proactiveEnabled: true,
  backendUrl: 'http://127.0.0.1:3000'
};

const tabSessions = new Map();
const tabSessionLocks = new Map();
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

async function persistTabSession(tabId, session) {
  tabSessions.set(tabId, session);
  if (chrome.storage?.session) {
    try {
      await chrome.storage.session.set({ [`session_${tabId}`]: session });
    } catch (_err) {
      // Ignore session storage failures in restricted contexts
    }
  }
}

async function loadTabSession(tabId) {
  if (tabSessions.has(tabId)) {
    return tabSessions.get(tabId);
  }
  if (chrome.storage?.session) {
    try {
      const key = `session_${tabId}`;
      const result = await chrome.storage.session.get(key);
      if (result && result[key]) {
        tabSessions.set(tabId, result[key]);
        return result[key];
      }
    } catch (_err) {
      // Ignore
    }
  }
  return null;
}

async function createBackendSession(backendUrl, tabId) {
  const response = await fetch(`${backendUrl}/api/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(5000)
  });

  if (!response.ok) {
    throw new Error(`Failed to create session (HTTP ${response.status})`);
  }

  const data = await response.json();
  const session = {
    sessionId: data.sessionId,
    token: data.token,
    seq: 0
  };
  await persistTabSession(tabId, session);
  return session;
}

async function ensureTabSession(backendUrl, tabId) {
  const existing = await loadTabSession(tabId);
  if (existing && existing.sessionId && existing.token) {
    return existing;
  }
  if (tabSessionLocks.has(tabId)) {
    return tabSessionLocks.get(tabId);
  }
  const promise = createBackendSession(backendUrl, tabId).finally(() => {
    tabSessionLocks.delete(tabId);
  });
  tabSessionLocks.set(tabId, promise);
  return promise;
}

async function syncTabContext(tabId, payload) {
  const settings = await getSettings();
  if (!settings.enabled) {
    return { ok: true, skipped: true };
  }

  const safeFields = Array.isArray(payload?.fields)
    ? payload.fields.filter((field) => field && !field.sensitive)
    : [];

  let session = await ensureTabSession(settings.backendUrl, tabId);
  session.seq += 1;

  const bodyPayload = {
    pageUrl: payload?.pageUrl || '',
    pageTitle: payload?.pageTitle || '',
    fields: safeFields,
    activeFieldId: payload?.activeFieldId || null,
    activeFieldValue: settings.sendActiveValue ? payload?.activeFieldValue ?? null : null,
    seq: session.seq
  };

  let response = await fetch(`${settings.backendUrl}/api/sessions/${session.sessionId}/context`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.token}`
    },
    body: JSON.stringify(bodyPayload),
    signal: AbortSignal.timeout(5000)
  });

  if (response.status === 401 || response.status === 404) {
    session = await createBackendSession(settings.backendUrl, tabId);
    session.seq += 1;
    bodyPayload.seq = session.seq;
    response = await fetch(`${settings.backendUrl}/api/sessions/${session.sessionId}/context`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`
      },
      body: JSON.stringify(bodyPayload),
      signal: AbortSignal.timeout(5000)
    });
  }

  await persistTabSession(tabId, session);

  if (!response.ok) {
    const errBody = await response.json().catch(() => ({}));
    return {
      ok: false,
      error: errBody.error || `Context sync failed (HTTP ${response.status})`
    };
  }

  const result = await response.json();
  tabSummaries.set(tabId, {
    sessionId: session.sessionId,
    pageUrl: bodyPayload.pageUrl,
    fieldCount: safeFields.length,
    activeFieldId: bodyPayload.activeFieldId,
    seq: result.seq,
    updatedAt: Date.now()
  });

  return { ok: true, sessionId: session.sessionId, seq: result.seq };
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

chrome.tabs.onRemoved.addListener((tabId) => {
  tabSessions.delete(tabId);
  tabSummaries.delete(tabId);
  if (chrome.storage?.session) {
    chrome.storage.session.remove(`session_${tabId}`).catch(() => {});
  }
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
    const tabId = sender?.tab?.id ?? 'default';
    syncTabContext(tabId, message.payload)
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: err?.message || 'Sync error' }));
    return true;
  }

  if (message.type === 'GET_TAB_SUMMARY') {
    const summary = tabSummaries.get(message.tabId) || null;
    sendResponse({ ok: true, summary });
    return false;
  }

  return false;
});
