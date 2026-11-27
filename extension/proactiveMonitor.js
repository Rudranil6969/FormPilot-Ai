(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.FormPilotProactiveMonitor = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function createProactiveMonitor({
    idleDelayMs = 20000,
    cooldownMs = 120000,
    editWindowMs = 15000,
    editThreshold = 4,
    nowFn = () => Date.now(),
    setTimeoutFn = setTimeout,
    clearTimeoutFn = clearTimeout,
    onTrigger = () => {}
  } = {}) {
    let enabled = true;
    const suppressedFields = new Set();
    const lastFieldTriggerAt = new Map();
    const firedKeys = new Set();
    const editTimestamps = new Map();

    let idleTimer = null;
    let currentFocusedField = null;

    function clearIdleTimer() {
      if (idleTimer !== null) {
        clearTimeoutFn(idleTimer);
        idleTimer = null;
      }
    }

    function canTrigger(field, dedupeKey) {
      if (!enabled) return false;
      if (!field || !field.fieldId || field.sensitive) return false;
      if (suppressedFields.has(field.fieldId)) return false;
      if (firedKeys.has(dedupeKey)) return false;

      const lastAt = lastFieldTriggerAt.get(field.fieldId);
      if (typeof lastAt === 'number' && nowFn() - lastAt < cooldownMs) {
        return false;
      }
      return true;
    }

    function emitTrigger(field, trigger, dedupeKey) {
      if (!canTrigger(field, dedupeKey)) return false;
      firedKeys.add(dedupeKey);
      lastFieldTriggerAt.set(field.fieldId, nowFn());
      onTrigger({ field, trigger });
      return true;
    }

    function setEnabled(nextEnabled) {
      enabled = Boolean(nextEnabled);
      if (!enabled) {
        clearIdleTimer();
      }
    }

    function setSuppressedFields(ids) {
      suppressedFields.clear();
      if (Array.isArray(ids)) {
        for (const id of ids) {
          if (typeof id === 'string' && id) {
            suppressedFields.add(id);
          }
        }
      }
    }

    function suppressField(fieldId) {
      if (typeof fieldId === 'string' && fieldId) {
        suppressedFields.add(fieldId);
        if (currentFocusedField && currentFocusedField.fieldId === fieldId) {
          clearIdleTimer();
        }
      }
    }

    function armIdleTimer(field, isEmpty) {
      clearIdleTimer();
      if (!enabled || !field || field.sensitive || !field.required || !isEmpty) {
        return;
      }
      const fieldSnapshot = field;
      idleTimer = setTimeoutFn(() => {
        idleTimer = null;
        if (!currentFocusedField || currentFocusedField.fieldId !== fieldSnapshot.fieldId) {
          return;
        }
        emitTrigger(fieldSnapshot, 'long_idle', `${fieldSnapshot.fieldId}:long_idle`);
      }, idleDelayMs);
    }

    function onFieldsUpdated(fields = []) {
      if (!Array.isArray(fields)) return;

      for (const field of fields) {
        if (!field || !field.fieldId || field.sensitive) continue;
        const errText = typeof field.error === 'string' ? field.error.trim() : '';
        if (!errText) {
          // Allow future distinct error if error clears
          for (const key of Array.from(firedKeys)) {
            if (key.startsWith(`${field.fieldId}:validation_error:`)) {
              firedKeys.delete(key);
            }
          }
          continue;
        }

        const dedupeKey = `${field.fieldId}:validation_error:${errText}`;
        emitTrigger(field, 'validation_error', dedupeKey);
      }
    }

    function onFieldFocused(field, { isEmpty = true } = {}) {
      currentFocusedField = field && !field.sensitive ? field : null;
      armIdleTimer(currentFocusedField, isEmpty);
    }

    function onFieldBlurred() {
      currentFocusedField = null;
      clearIdleTimer();
    }

    function onFieldEdited(field, { isEmpty = false } = {}) {
      if (!enabled || !field || !field.fieldId || field.sensitive) return;

      if (currentFocusedField && currentFocusedField.fieldId === field.fieldId) {
        if (isEmpty) {
          armIdleTimer(field, true);
        } else {
          clearIdleTimer();
        }
      }

      const now = nowFn();
      const prev = editTimestamps.get(field.fieldId) || [];
      const recent = prev.filter((ts) => now - ts <= editWindowMs);
      recent.push(now);
      editTimestamps.set(field.fieldId, recent);

      if (recent.length >= editThreshold) {
        emitTrigger(field, 'repeated_edits', `${field.fieldId}:repeated_edits`);
      }
    }

    return {
      setEnabled,
      setSuppressedFields,
      suppressField,
      getSuppressedFields: () => Array.from(suppressedFields),
      onFieldsUpdated,
      onFieldFocused,
      onFieldBlurred,
      onFieldEdited,
      destroy: clearIdleTimer
    };
  }

  return { createProactiveMonitor };
});
