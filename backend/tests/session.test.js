import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';
import { InMemorySessionStore } from '../models/sessionStore.js';

const TEST_EXT_ORIGIN = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
const TEST_SECRET = 'test-internal-secret-value';

function makeConfig(overrides = {}) {
  return loadConfig(
    {
      BACKEND_HOST: '127.0.0.1',
      BACKEND_PORT: '3000',
      AI_SERVER_URL: 'http://127.0.0.1:8000',
      OLLAMA_URL: 'http://127.0.0.1:11434',
      OLLAMA_MODEL: 'llama3.2:3b',
      INTERNAL_SHARED_SECRET: TEST_SECRET,
      EXTENSION_ORIGIN: TEST_EXT_ORIGIN,
      SESSION_TTL_SECONDS: '3600',
      ...overrides
    },
    { loadEnvFile: false }
  );
}

async function startTestServer(config, deps = {}) {
  const app = createApp(config, deps);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    store: app.locals.sessionStore,
    close: async () => {
      app.locals.sessionStore?.close();
      await new Promise((resolve) => server.close(resolve));
    }
  };
}

test('session lifecycle: create, update context on field focus, and read internally', async () => {
  const srv = await startTestServer(makeConfig());
  try {
    const createRes = await fetch(`${srv.baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { Origin: TEST_EXT_ORIGIN }
    });
    assert.equal(createRes.status, 201);
    assert.equal(createRes.headers.get('access-control-allow-origin'), TEST_EXT_ORIGIN);

    const { sessionId, token, expiresAt } = await createRes.json();
    assert.ok(sessionId);
    assert.ok(token);
    assert.ok(expiresAt);

    const contextPayload = {
      pageUrl: 'https://docs.google.com/forms/d/e/test/viewform',
      pageTitle: 'Test Form',
      seq: 1,
      activeFieldId: 'full-name',
      activeFieldValue: 'Ada Lovelace',
      fields: [
        {
          fieldId: 'full-name',
          type: 'text',
          label: 'Full Name',
          placeholder: 'Jane Doe',
          instructions: 'Legal name',
          error: '',
          required: true,
          options: [],
          sensitive: false
        }
      ]
    };

    const putRes = await fetch(`${srv.baseUrl}/api/sessions/${sessionId}/context`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        Origin: TEST_EXT_ORIGIN
      },
      body: JSON.stringify(contextPayload)
    });
    assert.equal(putRes.status, 200);
    const putBody = await putRes.json();
    assert.equal(putBody.updated, true);
    assert.equal(putBody.seq, 1);

    const getRes = await fetch(`${srv.baseUrl}/api/sessions/${sessionId}/context`, {
      headers: { 'X-Internal-Secret': TEST_SECRET }
    });
    assert.equal(getRes.status, 200);
    const getBody = await getRes.json();
    assert.equal(getBody.sessionId, sessionId);
    assert.equal(getBody.seq, 1);
    assert.equal(getBody.context.activeFieldId, 'full-name');
    assert.equal(getBody.context.activeFieldValue, 'Ada Lovelace');
    assert.equal(getBody.context.fields.length, 1);
    assert.equal(getBody.context.fields[0].label, 'Full Name');
  } finally {
    await srv.close();
  }
});

test('unauthorized requests are rejected for session and internal routes', async () => {
  const srv = await startTestServer(makeConfig());
  try {
    const createRes = await fetch(`${srv.baseUrl}/api/sessions`, { method: 'POST' });
    const { sessionId, token } = await createRes.json();

    const validBody = JSON.stringify({ fields: [], activeFieldId: null, seq: 1 });

    // Missing bearer token
    const noAuthPut = await fetch(`${srv.baseUrl}/api/sessions/${sessionId}/context`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: validBody
    });
    assert.equal(noAuthPut.status, 401);

    // Wrong bearer token
    const badAuthPut = await fetch(`${srv.baseUrl}/api/sessions/${sessionId}/context`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer wrong-token' },
      body: validBody
    });
    assert.equal(badAuthPut.status, 401);

    // Unknown session
    const missingSessionPut = await fetch(`${srv.baseUrl}/api/sessions/non-existent/context`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: validBody
    });
    assert.equal(missingSessionPut.status, 404);

    // Internal context route without secret or wrong secret
    const noSecretGet = await fetch(`${srv.baseUrl}/api/sessions/${sessionId}/context`);
    assert.equal(noSecretGet.status, 401);

    const badSecretGet = await fetch(`${srv.baseUrl}/api/sessions/${sessionId}/context`, {
      headers: { 'X-Internal-Secret': 'wrong' }
    });
    assert.equal(badSecretGet.status, 401);
  } finally {
    await srv.close();
  }
});

test('invalid payloads and CORS non-extension origins are rejected', async () => {
  const srv = await startTestServer(makeConfig());
  try {
    // Disallowed web origin
    const webOriginRes = await fetch(`${srv.baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { Origin: 'https://evil.example' }
    });
    assert.equal(webOriginRes.status, 403);
    assert.equal(webOriginRes.headers.get('access-control-allow-origin'), null);

    // Disallowed other extension ID when EXTENSION_ORIGIN is configured
    const wrongExtRes = await fetch(`${srv.baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { Origin: 'chrome-extension://pppppppppppppppppppppppppppppppp' }
    });
    assert.equal(wrongExtRes.status, 403);

    const createRes = await fetch(`${srv.baseUrl}/api/sessions`, { method: 'POST' });
    const { sessionId, token } = await createRes.json();

    const invalidCases = [
      // Malformed JSON
      '{bad-json',
      // Missing fields array
      JSON.stringify({ pageUrl: 'https://example.com' }),
      // Invalid field type
      JSON.stringify({ fields: [{ fieldId: 'f1', type: 'script', label: 'Bad' }] }),
      // Field object illegally carrying a "value" property
      JSON.stringify({ fields: [{ fieldId: 'f1', type: 'text', label: 'X', value: 'secret' }] }),
      // Sensitive field set as activeFieldId
      JSON.stringify({
        activeFieldId: 'pass',
        fields: [{ fieldId: 'pass', type: 'text', label: 'Password', sensitive: true }]
      }),
      // activeFieldValue without matching activeFieldId
      JSON.stringify({
        activeFieldId: 'missing',
        activeFieldValue: 'typed',
        fields: [{ fieldId: 'other', type: 'text', label: 'Other', sensitive: false }]
      })
    ];

    for (const rawBody of invalidCases) {
      const res = await fetch(`${srv.baseUrl}/api/sessions/${sessionId}/context`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: rawBody
      });
      assert.equal(res.status, 400, `Expected 400 for body: ${rawBody}`);
    }
  } finally {
    await srv.close();
  }
});

test('InMemorySessionStore enforces expiry and monotonic sequence numbers', async () => {
  let fakeNow = 1000000;
  const store = new InMemorySessionStore({
    sessionTtlSeconds: 10,
    cleanupIntervalMs: 0,
    nowFn: () => fakeNow
  });

  const { sessionId, token } = await store.createSession();

  const first = await store.updateContext(sessionId, {
    pageUrl: 'https://docs.google.com/forms/1',
    pageTitle: 'Form',
    fields: [{ fieldId: 'f1', type: 'text', label: 'Q1', sensitive: false }],
    activeFieldId: 'f1',
    activeFieldValue: null,
    seq: 2
  });
  assert.equal(first.updated, true);
  assert.equal(first.seq, 2);

  // Stale out-of-order seq=1 is ignored
  const stale = await store.updateContext(sessionId, {
    pageUrl: 'https://docs.google.com/forms/1',
    pageTitle: 'Form',
    fields: [],
    activeFieldId: null,
    activeFieldValue: null,
    seq: 1
  });
  assert.equal(stale.updated, false);
  assert.equal(stale.reason, 'stale_sequence');
  assert.equal(stale.seq, 2);

  // Advance clock past TTL (10s)
  fakeNow += 11000;
  const verifyExpired = await store.verifySessionToken(sessionId, token);
  assert.equal(verifyExpired.valid, false);
  assert.equal(verifyExpired.reason, 'not_found');
  assert.equal(await store.getContext(sessionId), null);
});
