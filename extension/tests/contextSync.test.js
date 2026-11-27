'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createContextSyncManager } = require('../contextSync.js');

test('contextSync debounces rapid focus switches and emits monotonic sequence numbers', async () => {
  let activeField = 'f1';
  const sent = [];

  const mgr = createContextSyncManager({
    debounceMs: 30,
    buildSnapshot: () => ({
      pageUrl: 'https://docs.google.com/forms/1',
      pageTitle: 'Form',
      activeFieldId: activeField,
      fields: [{ fieldId: activeField, type: 'text', label: activeField, sensitive: false }]
    }),
    sendUpdate: (payload) => sent.push(payload)
  });

  mgr.schedule();
  activeField = 'f2';
  mgr.schedule();
  activeField = 'f3';
  mgr.schedule();

  await new Promise((r) => setTimeout(r, 60));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].activeFieldId, 'f3');
  assert.equal(sent[0].seq, 1);

  // Deduplicates identical snapshot unless forced
  mgr.flush();
  assert.equal(sent.length, 1);

  // New focus triggers seq=2
  activeField = 'f4';
  mgr.flush();
  assert.equal(sent.length, 2);
  assert.equal(sent[1].activeFieldId, 'f4');
  assert.equal(sent[1].seq, 2);
});
