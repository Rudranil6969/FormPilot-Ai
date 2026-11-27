import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';

function makeConfig() {
  return loadConfig(
    {
      BACKEND_HOST: '127.0.0.1',
      BACKEND_PORT: '3000',
      AI_SERVER_URL: 'http://127.0.0.1:8000',
      INTERNAL_SHARED_SECRET: 'test-secret'
    },
    { loadEnvFile: false }
  );
}

async function startServer(config, deps = {}) {
  const app = createApp(config, deps);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: async () => {
      app.locals.sessionStore?.close();
      await new Promise((resolve) => server.close(resolve));
    }
  };
}

test('POST /api/sessions/:id/suggest validates triggers, blocks sensitive fields, and returns suggestion', async () => {
  const mockFetch = async (url, init) => {
    assert.equal(url, 'http://127.0.0.1:8000/internal/suggest');
    assert.equal(init.headers['X-Internal-Secret'], 'test-secret');
    const body = JSON.parse(init.body);
    assert.equal(body.fieldId, 'email-field');
    assert.equal(body.trigger, 'validation_error');
    return new Response(
      JSON.stringify({
        fieldId: 'email-field',
        trigger: 'validation_error',
        suggestion: 'Enter a valid email like alex@example.com.'
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const srv = await startServer(makeConfig(), { fetchImpl: mockFetch });
  try {
    const sessRes = await fetch(`${srv.baseUrl}/api/sessions`, { method: 'POST' });
    const { sessionId, token } = await sessRes.json();

    await fetch(`${srv.baseUrl}/api/sessions/${sessionId}/context`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        seq: 1,
        activeFieldId: 'email-field',
        fields: [
          { fieldId: 'email-field', type: 'email', label: 'Email', error: 'Invalid', sensitive: false },
          { fieldId: 'pw-field', type: 'text', label: 'Password', sensitive: true }
        ]
      })
    });

    // Rejects invalid trigger
    const badTrigger = await fetch(`${srv.baseUrl}/api/sessions/${sessionId}/suggest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ fieldId: 'email-field', trigger: 'spam' })
    });
    assert.equal(badTrigger.status, 400);

    // Rejects sensitive field
    const sensRes = await fetch(`${srv.baseUrl}/api/sessions/${sessionId}/suggest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ fieldId: 'pw-field', trigger: 'long_idle' })
    });
    assert.equal(sensRes.status, 400);

    // Valid suggestion request
    const okRes = await fetch(`${srv.baseUrl}/api/sessions/${sessionId}/suggest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ fieldId: 'email-field', trigger: 'validation_error' })
    });
    assert.equal(okRes.status, 200);
    const body = await okRes.json();
    assert.match(body.suggestion, /alex@example\.com/);
  } finally {
    await srv.close();
  }
});
