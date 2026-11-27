import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';

function makeConfig(overrides = {}) {
  return loadConfig(
    {
      BACKEND_HOST: '127.0.0.1',
      BACKEND_PORT: '3000',
      AI_SERVER_URL: 'http://127.0.0.1:8000',
      OLLAMA_URL: 'http://127.0.0.1:11434',
      OLLAMA_MODEL: 'llama3.2:3b',
      INTERNAL_SHARED_SECRET: 'test-secret',
      ...overrides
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

test('POST /api/sessions/:id/chat proxies NDJSON stream and enforces auth & validation', async () => {
  const mockFetch = async (url, init) => {
    assert.equal(url, 'http://127.0.0.1:8000/internal/chat');
    assert.equal(init.headers['X-Internal-Secret'], 'test-secret');
    const body = JSON.parse(init.body);
    assert.equal(body.message, 'what do I write here?');

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode('{"type":"token","text":"Enter "}\n'));
        controller.enqueue(encoder.encode('{"type":"token","text":"your name."}\n'));
        controller.enqueue(encoder.encode('{"type":"done"}\n'));
        controller.close();
      }
    });

    return new Response(stream, {
      status: 200,
      headers: { 'Content-Type': 'application/x-ndjson' }
    });
  };

  const srv = await startServer(makeConfig(), { fetchImpl: mockFetch });
  try {
    const createRes = await fetch(`${srv.baseUrl}/api/sessions`, { method: 'POST' });
    const { sessionId, token } = await createRes.json();

    // Unauthenticated
    const unauthRes = await fetch(`${srv.baseUrl}/api/sessions/${sessionId}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'hi' })
    });
    assert.equal(unauthRes.status, 401);

    // Invalid empty message
    const badRes = await fetch(`${srv.baseUrl}/api/sessions/${sessionId}/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ message: '   ' })
    });
    assert.equal(badRes.status, 400);

    // Valid streaming chat
    const chatRes = await fetch(`${srv.baseUrl}/api/sessions/${sessionId}/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ message: 'what do I write here?' })
    });
    assert.equal(chatRes.status, 200);
    const text = await chatRes.text();
    const events = text.trim().split('\n').map((line) => JSON.parse(line));
    assert.deepEqual(events, [
      { type: 'token', text: 'Enter ' },
      { type: 'token', text: 'your name.' },
      { type: 'done' }
    ]);
  } finally {
    await srv.close();
  }
});

test('POST /api/sessions/:id/chat returns 502 when ai-server is unreachable', async () => {
  const mockFetch = async () => {
    throw new Error('connect ECONNREFUSED');
  };

  const srv = await startServer(makeConfig(), { fetchImpl: mockFetch });
  try {
    const createRes = await fetch(`${srv.baseUrl}/api/sessions`, { method: 'POST' });
    const { sessionId, token } = await createRes.json();

    const chatRes = await fetch(`${srv.baseUrl}/api/sessions/${sessionId}/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ message: 'help' })
    });
    assert.equal(chatRes.status, 502);
    const body = await chatRes.json();
    assert.match(body.error, /unreachable/i);
  } finally {
    await srv.close();
  }
});
