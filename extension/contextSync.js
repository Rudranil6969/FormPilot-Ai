(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.FormPilotContextSync = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function createContextSyncManager({
    debounceMs = 150,
    buildSnapshot,
    sendUpdate
  } = {}) {
    let seq = 0;
    let timer = null;
    let lastFingerprint = '';

    function computeFingerprint(snapshot) {
      return JSON.stringify({
        pageUrl: snapshot.pageUrl || '',
        pageTitle: snapshot.pageTitle || '',
        activeFieldId: snapshot.activeFieldId || null,
        activeFieldValue: snapshot.activeFieldValue ?? null,
        fields: snapshot.fields || []
      });
    }

    function dispatch(force = false) {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      const snapshot = buildSnapshot();
      const fingerprint = computeFingerprint(snapshot);
      if (!force && fingerprint === lastFingerprint) {
        return null;
      }
      lastFingerprint = fingerprint;
      seq += 1;
      const payload = { ...snapshot, seq };
      sendUpdate(payload);
      return payload;
    }

    function schedule({ immediate = false, force = false } = {}) {
      if (immediate) {
        return dispatch(force);
      }
      if (timer) {
        clearTimeout(timer);
      }
      timer = setTimeout(() => {
        timer = null;
        dispatch(force);
      }, debounceMs);
      return null;
    }

    function cancel() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    }

    return {
      schedule,
      flush: (force = false) => dispatch(force),
      cancel,
      getSeq: () => seq
    };
  }

  return { createContextSyncManager };
});
