import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';
import { InMemorySessionStore } from '../models/sessionStore.js';

const TEST_SECRET = 'test-phone-secret';

function makeConfig(overrides = {}) {
  return loadConfig(
    {
      BACKEND_HOST: '127.0.0.1',
      BACKEND_PORT: '3000',
      INTERNAL_SHARED_SECRET: TEST_SECRET,
      PAIR_CODE_TTL_SECONDS: '600',
      ...overrides
    },
    { loadEnvFile: false }
  );
}

async function startServer(config, store) {
  const app = createApp(config, { sessionStore: store });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: async () => {
      store.close();
      await new Promise((resolve) => server.close(resolve));
    }
  };
}

test('pairing code creates single-use 6-digit code and links call UUID (JSON and form-urlencoded)', async () => {
  const store = new InMemorySessionStore({ cleanupIntervalMs: 0 });
  const srv = await startServer(makeConfig(), store);

  try {
    const sessRes = await fetch(`${srv.baseUrl}/api/sessions`, { method: 'POST' });
    const { sessionId, token } = await sessRes.json();

    await fetch(`${srv.baseUrl}/api/sessions/${sessionId}/context`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        seq: 1,
        activeFieldId: 'f1',
        fields: [{ fieldId: 'f1', type: 'text', label: 'Project Name', sensitive: false }]
      })
    });

    // Unauthenticated pair request rejected
    const unauthPair = await fetch(`${srv.baseUrl}/api/sessions/${sessionId}/pair`, {
      method: 'POST'
    });
    assert.equal(unauthPair.status, 401);

    const pairRes = await fetch(`${srv.baseUrl}/api/sessions/${sessionId}/pair`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(pairRes.status, 201);
    const { code } = await pairRes.json();
    assert.match(code, /^\d{6}$/);

    const callUuid = crypto.randomUUID();
    // Asterisk CURL() sends application/x-www-form-urlencoded
    const linkRes = await fetch(`${srv.baseUrl}/api/phone/link`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Internal-Secret': TEST_SECRET
      },
      body: `code=${code}&callUuid=${callUuid}`
    });
    assert.equal(linkRes.status, 200);
    const linkBody = await linkRes.json();
    assert.equal(linkBody.ok, true);
    assert.equal(linkBody.sessionId, sessionId);

    // Code is single-use: second attempt fails
    const reuseRes = await fetch(`${srv.baseUrl}/api/phone/link`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Secret': TEST_SECRET
      },
      body: JSON.stringify({ code, callUuid: crypto.randomUUID() })
    });
    assert.equal(reuseRes.status, 400);

    // Lookup call context by UUID
    const callCtxRes = await fetch(`${srv.baseUrl}/api/phone/calls/${callUuid}`, {
      headers: { 'X-Internal-Secret': TEST_SECRET }
    });
    assert.equal(callCtxRes.status, 200);
    const callCtx = await callCtxRes.json();
    assert.equal(callCtx.sessionId, sessionId);
    assert.equal(callCtx.context.fields[0].label, 'Project Name');
  } finally {
    await srv.close();
  }
});

test('pairing codes expire after 10 minutes and lock out after repeated wrong attempts', async () => {
  let fakeNow = 1_000_000;
  const store = new InMemorySessionStore({
    sessionTtlSeconds: 3600,
    pairCodeTtlSeconds: 600,
    maxPairAttempts: 3,
    cleanupIntervalMs: 0,
    nowFn: () => fakeNow
  });
  const srv = await startServer(makeConfig(), store);

  try {
    const sessRes = await fetch(`${srv.baseUrl}/api/sessions`, { method: 'POST' });
    const { sessionId, token } = await sessRes.json();

    const pairRes = await fetch(`${srv.baseUrl}/api/sessions/${sessionId}/pair`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` }
    });
    const { code } = await pairRes.json();

    // Advance clock past 10 minutes
    fakeNow += 601_000;
    const expiredRes = await fetch(`${srv.baseUrl}/api/phone/link`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Secret': TEST_SECRET
      },
      body: JSON.stringify({ code, callUuid: crypto.randomUUID() })
    });
    assert.equal(expiredRes.status, 400);

    // Trigger attempt limit (maxPairAttempts = 3, already had 1 failure above)
    await fetch(`${srv.baseUrl}/api/phone/link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Internal-Secret': TEST_SECRET },
      body: JSON.stringify({ code: '111111', callUuid: crypto.randomUUID() })
    });
    const thirdFail = await fetch(`${srv.baseUrl}/api/phone/link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Internal-Secret': TEST_SECRET },
      body: JSON.stringify({ code: '222222', callUuid: crypto.randomUUID() })
    });
    assert.equal(thirdFail.status, 429);
  } finally {
    await srv.close();
  }
});
