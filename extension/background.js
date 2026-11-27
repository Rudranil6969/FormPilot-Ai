'use strict';

const DEFAULT_SETTINGS = {
  enabled: true,
  sendActiveValue: false,
  proactiveEnabled: true,
  backendUrl: 'http://127.0.0.1:3000'
};

const tabSessions = new Map();
const tabSessionLocks = new Map();
const tabSyncQueues = new Map();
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

function enqueueTabSync(tabId, taskFn) {
  const prev = tabSyncQueues.get(tabId) || Promise.resolve();
  const next = prev.then(taskFn, taskFn).finally(() => {
    if (tabSyncQueues.get(tabId) === next) {
      tabSyncQueues.delete(tabId);
    }
  });
  tabSyncQueues.set(tabId, next);
  return next;
}

async function syncTabContextNow(tabId, payload) {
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

function syncTabContext(tabId, payload) {
  return enqueueTabSync(tabId, () => syncTabContextNow(tabId, payload));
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

async function streamChatForTab(tabId, { message, contextSnapshot }, onEvent) {
  const settings = await getSettings();
  if (!settings.enabled) {
    onEvent({ type: 'CHAT_ERROR', error: 'FormPilot-AI is turned off.' });
    return;
  }

  if (contextSnapshot) {
    const synced = await syncTabContext(tabId, contextSnapshot);
    if (!synced.ok) {
      onEvent({ type: 'CHAT_ERROR', error: synced.error || 'Could not sync page context.' });
      return;
    }
  }
  let session = await loadTabSession(tabId);
  if (!session) {
    session = await ensureTabSession(settings.backendUrl, tabId);
  }

  const doChatFetch = (activeSession) =>
    fetch(`${settings.backendUrl}/api/sessions/${activeSession.sessionId}/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${activeSession.token}`
      },
      body: JSON.stringify({ message }),
      signal: AbortSignal.timeout(35000)
    });

  let response = await doChatFetch(session);

  if ((response.status === 401 || response.status === 404) && contextSnapshot) {
    await createBackendSession(settings.backendUrl, tabId);
    const synced = await syncTabContext(tabId, contextSnapshot);
    if (synced.ok) {
      session = await loadTabSession(tabId);
      response = await doChatFetch(session);
    }
  }

  if (!response.ok || !response.body) {
    const errBody = await response.json().catch(() => ({}));
    onEvent({
      type: 'CHAT_ERROR',
      error: errBody.error || `Chat request failed (HTTP ${response.status})`
    });
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let newlineIndex = buffer.indexOf('\n');
    while (newlineIndex !== -1) {
      const line = buffer.slice(0, newlineIndex).trim();
      buffer = buffer.slice(newlineIndex + 1);
      if (line) {
        try {
          const evt = JSON.parse(line);
          if (evt.type === 'token') {
            onEvent({ type: 'CHAT_TOKEN', text: evt.text || '' });
          } else if (evt.type === 'error') {
            onEvent({ type: 'CHAT_ERROR', error: evt.error || 'AI error' });
            return;
          } else if (evt.type === 'done') {
            onEvent({ type: 'CHAT_DONE' });
            return;
          }
        } catch (_err) {
          // Ignore malformed partial line
        }
      }
      newlineIndex = buffer.indexOf('\n');
    }
  }

  onEvent({ type: 'CHAT_DONE' });
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'formpilot-chat') return;

  port.onMessage.addListener((msg) => {
    if (!msg || msg.type !== 'CHAT_SEND') return;
    const tabId = port.sender?.tab?.id ?? 'default';

    streamChatForTab(tabId, msg.payload || {}, (evt) => {
      try {
        port.postMessage(evt);
      } catch (_err) {
        // Port already closed
      }
    }).catch((err) => {
      try {
        port.postMessage({
          type: 'CHAT_ERROR',
          error: err?.message || 'Unable to reach FormPilot-AI backend.'
        });
      } catch (_err) {
        // Port already closed
      }
    });
  });
});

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

async function requestPairingCode(tabId, contextSnapshot) {
  const settings = await getSettings();
  if (!settings.enabled) {
    return { ok: false, error: 'FormPilot-AI is turned off.' };
  }

  let session = await loadTabSession(tabId);
  if (!session && contextSnapshot) {
    const synced = await syncTabContext(tabId, contextSnapshot);
    if (!synced.ok) {
      return { ok: false, error: synced.error || 'Could not sync context.' };
    }
    session = await loadTabSession(tabId);
  }
  if (!session) {
    session = await ensureTabSession(settings.backendUrl, tabId);
  }

  const doPair = (activeSession) =>
    fetch(`${settings.backendUrl}/api/sessions/${activeSession.sessionId}/pair`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${activeSession.token}`
      },
      signal: AbortSignal.timeout(5000)
    });

  let response = await doPair(session);
  if (response.status === 401 || response.status === 404) {
    await createBackendSession(settings.backendUrl, tabId);
    if (contextSnapshot) {
      await syncTabContext(tabId, contextSnapshot);
    }
    session = await loadTabSession(tabId);
    response = await doPair(session);
  }

  if (!response.ok) {
    const errBody = await response.json().catch(() => ({}));
    return { ok: false, error: errBody.error || `Failed to create pairing code (HTTP ${response.status})` };
  }

  const data = await response.json();
  return { ok: true, code: data.code, expiresAt: data.expiresAt, expiresInSeconds: data.expiresInSeconds };
}

async function requestProactiveSuggestion(tabId, { fieldId, trigger, contextSnapshot }) {
  const settings = await getSettings();
  if (!settings.enabled || !settings.proactiveEnabled) {
    return { ok: false, skipped: true };
  }

  if (contextSnapshot) {
    const synced = await syncTabContext(tabId, contextSnapshot);
    if (!synced.ok) {
      return { ok: false, error: synced.error || 'Could not sync context.' };
    }
  }

  const session = await loadTabSession(tabId);
  if (!session) {
    return { ok: false, error: 'No active session' };
  }

  const response = await fetch(`${settings.backendUrl}/api/sessions/${session.sessionId}/suggest`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.token}`
    },
    body: JSON.stringify({ fieldId, trigger }),
    signal: AbortSignal.timeout(15000)
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return { ok: false, error: data.error || `Suggest failed (HTTP ${response.status})` };
  }
  return { ok: true, suggestion: data.suggestion || '', fieldId, trigger };
}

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

  if (message.type === 'REQUEST_PAIR_CODE') {
    const tabId = sender?.tab?.id ?? 'default';
    requestPairingCode(tabId, message.payload?.contextSnapshot)
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: err?.message || 'Pairing error' }));
    return true;
  }

  if (message.type === 'REQUEST_PROACTIVE_SUGGESTION') {
    const tabId = sender?.tab?.id ?? 'default';
    requestProactiveSuggestion(tabId, message.payload || {})
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: err?.message || 'Suggestion error' }));
    return true;
  }

  return false;
});
