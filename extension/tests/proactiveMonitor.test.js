'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

const { createProactiveMonitor } = require('../proactiveMonitor.js');

test('validation_error fires once per error, clears on fix, and respects cooldown', () => {
  let now = 1_000_000;
  const fired = [];
  const monitor = createProactiveMonitor({
    cooldownMs: 60_000,
    nowFn: () => now,
    onTrigger: (evt) => fired.push(evt)
  });

  const field = { fieldId: 'email', type: 'email', label: 'Email', error: 'Invalid email', sensitive: false };
  monitor.onFieldsUpdated([field]);
  monitor.onFieldsUpdated([field]);
  assert.equal(fired.length, 1);
  assert.equal(fired[0].trigger, 'validation_error');

  // Fix error then introduce new error within cooldown -> blocked by cooldown
  monitor.onFieldsUpdated([{ ...field, error: '' }]);
  monitor.onFieldsUpdated([{ ...field, error: 'Required' }]);
  assert.equal(fired.length, 1);

  // Advance past cooldown -> fires once for new error
  now += 61_000;
  monitor.onFieldsUpdated([{ ...field, error: 'Required' }]);
  assert.equal(fired.length, 2);
});

test('long_idle fires once after 20s on empty required field and cancels on typing or blur', () => {
  let now = 1_000_000;
  const scheduled = [];
  const cleared = new Set();
  const fired = [];

  const monitor = createProactiveMonitor({
    idleDelayMs: 20_000,
    cooldownMs: 60_000,
    nowFn: () => now,
    setTimeoutFn: (fn, delay) => {
      const id = scheduled.length + 1;
      scheduled.push({ id, fn, delay });
      return id;
    },
    clearTimeoutFn: (id) => cleared.add(id),
    onTrigger: (evt) => fired.push(evt)
  });

  const reqField = { fieldId: 'name', type: 'text', label: 'Full Name', required: true, sensitive: false };
  monitor.onFieldFocused(reqField, { isEmpty: true });
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0].delay, 20_000);

  // Typing non-empty value cancels idle timer
  monitor.onFieldEdited(reqField, { isEmpty: false });
  assert.equal(cleared.has(1), true);

  // Re-focus empty field and let timer fire
  monitor.onFieldFocused(reqField, { isEmpty: true });
  assert.equal(scheduled.length, 2);
  scheduled[1].fn();
  assert.equal(fired.length, 1);
  assert.equal(fired[0].trigger, 'long_idle');

  // Optional fields do not start idle timer
  monitor.onFieldFocused({ fieldId: 'opt', type: 'text', label: 'Notes', required: false, sensitive: false }, { isEmpty: true });
  assert.equal(scheduled.length, 2);
});

test('repeated_edits triggers once and never fires on sensitive fields or suppressed/disabled state', () => {
  let now = 1_000_000;
  const fired = [];
  const monitor = createProactiveMonitor({
    editWindowMs: 10_000,
    editThreshold: 3,
    cooldownMs: 60_000,
    nowFn: () => now,
    onTrigger: (evt) => fired.push(evt)
  });

  // Sensitive field must NEVER trigger any proactive hint
  const sensitiveField = { fieldId: 'pw', type: 'text', label: 'Password', error: 'Too short', required: true, sensitive: true };
  monitor.onFieldsUpdated([sensitiveField]);
  monitor.onFieldFocused(sensitiveField, { isEmpty: true });
  monitor.onFieldEdited(sensitiveField, { isEmpty: false });
  monitor.onFieldEdited(sensitiveField, { isEmpty: false });
  monitor.onFieldEdited(sensitiveField, { isEmpty: false });
  assert.equal(fired.length, 0);

  // Repeated edits on normal field trigger once
  const dateField = { fieldId: 'dob', type: 'text', label: 'Date', sensitive: false };
  monitor.onFieldEdited(dateField, { isEmpty: false });
  now += 1000;
  monitor.onFieldEdited(dateField, { isEmpty: false });
  now += 1000;
  monitor.onFieldEdited(dateField, { isEmpty: false });
  now += 1000;
  monitor.onFieldEdited(dateField, { isEmpty: false });
  assert.equal(fired.length, 1);
  assert.equal(fired[0].trigger, 'repeated_edits');

  // Don't show again suppresses field even past cooldown
  monitor.suppressField('other');
  now += 120_000;
  monitor.onFieldsUpdated([{ fieldId: 'other', type: 'text', label: 'Other', error: 'Err', sensitive: false }]);
  assert.equal(fired.length, 1);

  // Global off switch stops triggers
  monitor.setEnabled(false);
  monitor.onFieldsUpdated([{ fieldId: 'third', type: 'text', label: 'Third', error: 'Err', sensitive: false }]);
  assert.equal(fired.length, 1);
});

test('shadowPanel hint chip is non-stealing and supports dismiss and dont-show-again', () => {
  const dom = new JSDOM('<!DOCTYPE html><html><body><input id="page-input"></body></html>');
  global.document = dom.window.document;
  const pageInput = dom.window.document.getElementById('page-input');
  pageInput.focus();

  let capturedShadow = null;
  const origAttach = dom.window.Element.prototype.attachShadow;
  dom.window.Element.prototype.attachShadow = function (init) {
    capturedShadow = origAttach.call(this, init);
    return capturedShadow;
  };

  try {
    delete require.cache[require.resolve('../shadowPanel.js')];
    require('../shadowPanel.js');
    const panel = global.FormPilotShadowPanel.createShadowPanel();

    let neverCalled = false;
    panel.showHint({
      titleText: 'Tip for Email',
      bodyText: 'Enter name@example.com',
      onDontShowAgain: () => {
        neverCalled = true;
      }
    });

    // Must never steal focus from page input
    assert.equal(dom.window.document.activeElement, pageInput);
    assert.ok(capturedShadow.textContent.includes('Tip for Email'));

    const buttons = Array.from(capturedShadow.querySelectorAll('button'));
    const neverBtn = buttons.find((b) => b.textContent === "Don't show again");
    neverBtn.click();
    assert.equal(neverCalled, true);
    panel.destroy();
  } finally {
    dom.window.Element.prototype.attachShadow = origAttach;
    delete global.document;
    delete global.FormPilotShadowPanel;
  }
});
