'use strict';

const DEFAULT_SETTINGS = {
  enabled: true,
  sendActiveValue: false,
  proactiveEnabled: true,
  backendUrl: 'http://127.0.0.1:3000'
};

const toggleEnabled = document.getElementById('toggle-enabled');
const toggleSendValue = document.getElementById('toggle-send-value');
const toggleProactive = document.getElementById('toggle-proactive');
const backendUrlInput = document.getElementById('backend-url');
const saveUrlBtn = document.getElementById('save-url');
const urlFeedback = document.getElementById('url-feedback');
const statusBadge = document.getElementById('status-badge');
const depsList = document.getElementById('deps-list');
const refreshBtn = document.getElementById('refresh-health');
const resetHintsBtn = document.getElementById('reset-hints');

function isLocalhostUrl(rawUrl) {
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

function renderHealth(result) {
  depsList.textContent = '';

  if (!result || !result.ok) {
    statusBadge.textContent = 'Offline';
    statusBadge.className = 'badge badge-down';
    const line = document.createElement('div');
    line.textContent = result?.error || 'Backend unreachable';
    depsList.appendChild(line);
    return;
  }

  const { status, dependencies } = result.health || {};
  if (status === 'ok') {
    statusBadge.textContent = 'Ready';
    statusBadge.className = 'badge badge-ok';
  } else {
    statusBadge.textContent = 'Degraded';
    statusBadge.className = 'badge badge-degraded';
  }

  const entries = [
    ['Backend', dependencies?.backend?.status || 'unknown'],
    ['AI Server', dependencies?.aiServer?.status || 'unknown'],
    ['Ollama', dependencies?.ollama?.status || 'unknown']
  ];

  for (const [name, state] of entries) {
    const row = document.createElement('div');
    row.textContent = `${name}: ${state}`;
    depsList.appendChild(row);
  }
}

function refreshHealth() {
  statusBadge.textContent = 'Checking...';
  statusBadge.className = 'badge badge-unknown';
  chrome.runtime.sendMessage({ type: 'GET_BACKEND_HEALTH' }, renderHealth);
}

chrome.storage.local.get(DEFAULT_SETTINGS, (settings) => {
  toggleEnabled.checked = settings.enabled !== false;
  toggleSendValue.checked = Boolean(settings.sendActiveValue);
  toggleProactive.checked = settings.proactiveEnabled !== false;
  backendUrlInput.value = settings.backendUrl || DEFAULT_SETTINGS.backendUrl;
  refreshHealth();
});

toggleEnabled.addEventListener('change', () => {
  chrome.storage.local.set({ enabled: toggleEnabled.checked });
});

toggleSendValue.addEventListener('change', () => {
  chrome.storage.local.set({ sendActiveValue: toggleSendValue.checked });
});

toggleProactive.addEventListener('change', () => {
  chrome.storage.local.set({ proactiveEnabled: toggleProactive.checked });
});

saveUrlBtn.addEventListener('click', () => {
  const candidate = backendUrlInput.value.trim().replace(/\/+$/, '');
  if (!isLocalhostUrl(candidate)) {
    urlFeedback.textContent = 'Only http://127.0.0.1 or http://localhost URLs are allowed.';
    return;
  }
  chrome.storage.local.set({ backendUrl: candidate }, () => {
    urlFeedback.textContent = 'Saved.';
    refreshHealth();
  });
});

refreshBtn.addEventListener('click', refreshHealth);

resetHintsBtn.addEventListener('click', () => {
  chrome.storage.local.set({ suppressedProactiveFields: [] }, () => {
    urlFeedback.textContent = 'Hidden field hints reset.';
  });
});
