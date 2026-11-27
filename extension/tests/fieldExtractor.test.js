'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const extractor = require('../fieldExtractor.js');

const FIXTURE_PATH = path.resolve(__dirname, 'fixtures/test-form.html');

function loadFixtureDom() {
  const html = fs.readFileSync(FIXTURE_PATH, 'utf8');
  return new JSDOM(html);
}

test('extractFields detects standard HTML and Google Forms ARIA questions with accurate metadata', () => {
  const dom = loadFixtureDom();
  const { fields } = extractor.extractFields(dom.window.document, { includeMap: true });

  const byId = new Map(fields.map((f) => [f.fieldId, f]));

  // Standard HTML fields
  assert.deepEqual(byId.get('full-name'), {
    fieldId: 'full-name',
    type: 'text',
    label: 'Full Name',
    placeholder: 'Jane Doe',
    instructions: 'Enter your legal first and last name.',
    error: '',
    required: true,
    options: [],
    sensitive: false
  });

  assert.deepEqual(byId.get('contact-email'), {
    fieldId: 'contact-email',
    type: 'email',
    label: 'Contact Email',
    placeholder: '',
    instructions: 'We send confirmation receipts here.',
    error: 'Please enter a valid email address.',
    required: false,
    options: [],
    sensitive: false
  });

  assert.equal(byId.get('household-size').type, 'number');
  assert.equal(byId.get('start-date').type, 'date');

  assert.equal(byId.get('country').type, 'select');
  assert.equal(byId.get('country').required, true);
  assert.deepEqual(byId.get('country').options, ['United States', 'Canada', 'India']);

  assert.equal(byId.get('contactMethod').type, 'radio');
  assert.equal(byId.get('contactMethod').label, 'Preferred Contact Method');
  assert.deepEqual(byId.get('contactMethod').options, ['Email', 'Phone']);

  assert.equal(byId.get('comments').type, 'textarea');

  // Google Forms ARIA fields
  assert.deepEqual(byId.get('gf-project-title'), {
    fieldId: 'gf-project-title',
    type: 'text',
    label: 'Project Title',
    placeholder: '',
    instructions: 'Use 3 to 6 words describing your project.',
    error: '',
    required: true,
    options: [],
    sensitive: false
  });

  assert.equal(byId.get('gf-env').type, 'radio');
  assert.equal(byId.get('gf-env').required, true);
  assert.deepEqual(byId.get('gf-env').options, ['Local Only', 'Hybrid LAN']);

  assert.equal(byId.get('gf-compliance').type, 'checkbox');
  assert.deepEqual(byId.get('gf-compliance').options, ['HIPAA', 'GDPR']);

  assert.equal(byId.get('gf-team-size').type, 'select');
  assert.deepEqual(byId.get('gf-team-size').options, ['1-5', '6-20']);

  assert.equal(byId.get('gf-summary').type, 'textarea');
  assert.equal(byId.get('gf-summary').label, 'Executive Summary');
  assert.equal(byId.get('gf-summary').required, true);
  assert.equal(byId.get('gf-summary').instructions, 'Briefly explain your goal in 2 sentences.');
  assert.equal(byId.get('gf-summary').error, 'This is a required question');

  assert.equal(fields.length, 12);
});

test('extractFields excludes all sensitive and hidden fields', () => {
  const dom = loadFixtureDom();
  const fields = extractor.extractFields(dom.window.document);

  const ids = new Set(fields.map((f) => f.fieldId));
  const labels = fields.map((f) => f.label.toLowerCase());

  for (const forbidden of ['csrf_token', 'fbzx', 'acct-pass', 'cc-num', 'otp-code', 'ssn-field', 'gf-passport']) {
    assert.equal(ids.has(forbidden), false, `Expected ${forbidden} to be excluded`);
  }

  for (const label of labels) {
    assert.equal(label.includes('password'), false);
    assert.equal(label.includes('credit card'), false);
    assert.equal(label.includes('verification code'), false);
    assert.equal(label.includes('social security'), false);
    assert.equal(label.includes('passport'), false);
  }
});

test('readSafeFieldValue refuses to read values from sensitive or hidden inputs', () => {
  const dom = loadFixtureDom();
  const doc = dom.window.document;

  const passEl = doc.getElementById('acct-pass');
  assert.equal(
    extractor.readSafeFieldValue(passEl, { fieldId: 'acct-pass', sensitive: false }),
    null
  );

  const hiddenEl = doc.querySelector('input[name="csrf_token"]');
  assert.equal(
    extractor.readSafeFieldValue(hiddenEl, { fieldId: 'csrf_token', sensitive: false }),
    null
  );

  const nameEl = doc.getElementById('full-name');
  nameEl.value = 'Alice Smith';
  assert.equal(
    extractor.readSafeFieldValue(nameEl, { fieldId: 'full-name', sensitive: true }),
    null
  );
  assert.equal(
    extractor.readSafeFieldValue(nameEl, { fieldId: 'full-name', sensitive: false }),
    'Alice Smith'
  );
});

test('shadowPanel isolates UI in Shadow DOM and renders text safely without HTML injection', () => {
  const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>');
  global.document = dom.window.document;

  // Spy on attachShadow to inspect closed shadow root content during test
  let capturedShadow = null;
  const origAttachShadow = dom.window.Element.prototype.attachShadow;
  dom.window.Element.prototype.attachShadow = function (init) {
    capturedShadow = origAttachShadow.call(this, init);
    return capturedShadow;
  };

  try {
    delete require.cache[require.resolve('../shadowPanel.js')];
    require('../shadowPanel.js');
    const panel = global.FormPilotShadowPanel.createShadowPanel();

    assert.ok(capturedShadow, 'Expected shadow root to be attached');
    assert.equal(panel.host.id, 'formpilot-ai-root');

    // Attempt HTML/script injection via field label and chat message
    const injected = '<img src=x onerror=alert(1)><b>Injected</b>';
    panel.setContext({
      fields: [{ fieldId: 'f1', type: 'text', label: injected, required: false }],
      activeField: { fieldId: 'f1', type: 'text', label: injected, required: false }
    });
    panel.addMessage('assistant', injected);

    assert.equal(capturedShadow.querySelectorAll('img').length, 0);
    assert.equal(capturedShadow.querySelectorAll('b').length, 0);
    assert.ok(capturedShadow.textContent.includes(injected));

    panel.setEnabled(false);
    assert.equal(panel.host.classList.contains('fp-hidden'), true);
    panel.destroy();
  } finally {
    dom.window.Element.prototype.attachShadow = origAttachShadow;
    delete global.document;
    delete global.FormPilotShadowPanel;
  }
});
