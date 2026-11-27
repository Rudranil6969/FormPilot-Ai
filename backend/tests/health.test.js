import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';
import { getSystemHealth } from '../services/healthService.js';

function makeConfig(overrides = {}) {
  return loadConfig(
    {
      BACKEND_HOST: '127.0.0.1',
      BACKEND_PORT: '3000',
      AI_SERVER_URL: 'http://127.0.0.1:8000',
      OLLAMA_URL: 'http://127.0.0.1:11434',
      OLLAMA_MODEL: 'llama3.2:3b',
      HEALTH_CHECK_TIMEOUT_MS: '500',
      ...overrides
    },
    { loadEnvFile: false }
  );
}

test('getSystemHealth reports ok when aiServer and ollama with configured model are up', async () => {
  const config = makeConfig();
  const mockFetch = async (url) => {
    if (url.endsWith('/health')) {
      return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
    }
    if (url.endsWith('/api/tags')) {
      return new Response(JSON.stringify({ models: [{ name: 'llama3.2:3b' }] }), { status: 200 });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const report = await getSystemHealth(config, { fetchImpl: mockFetch });
  assert.equal(report.service, 'backend');
  assert.equal(report.status, 'ok');
  assert.equal(report.dependencies.backend.status, 'up');
  assert.equal(report.dependencies.aiServer.status, 'up');
  assert.equal(report.dependencies.ollama.status, 'up');
  assert.equal(report.dependencies.ollama.modelAvailable, true);
});

test('getSystemHealth reports degraded when Ollama is off', async () => {
  const config = makeConfig();
  const mockFetch = async (url) => {
    if (url.endsWith('/health')) {
      return new Response(JSON.stringify({ status: 'degraded' }), { status: 200 });
    }
    if (url.endsWith('/api/tags')) {
      const err = new Error('connect ECONNREFUSED');
      err.cause = { code: 'ECONNREFUSED' };
      throw err;
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const report = await getSystemHealth(config, { fetchImpl: mockFetch });
  assert.equal(report.status, 'degraded');
  assert.equal(report.dependencies.backend.status, 'up');
  assert.equal(report.dependencies.aiServer.status, 'up');
  assert.equal(report.dependencies.aiServer.reportedStatus, 'degraded');
  assert.equal(report.dependencies.ollama.status, 'down');
  assert.equal(report.dependencies.ollama.modelAvailable, false);
  assert.equal(report.dependencies.ollama.error, 'ECONNREFUSED');
});

test('getSystemHealth reports modelAvailable false when configured model is missing', async () => {
  const config = makeConfig({ OLLAMA_MODEL: 'llama3.2:3b' });
  const mockFetch = async (url) => {
    if (url.endsWith('/health')) {
      return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
    }
    return new Response(JSON.stringify({ models: [{ name: 'other:model' }] }), { status: 200 });
  };

  const report = await getSystemHealth(config, { fetchImpl: mockFetch });
  assert.equal(report.status, 'ok');
  assert.equal(report.dependencies.ollama.status, 'up');
  assert.equal(report.dependencies.ollama.modelAvailable, false);
});

test('GET /health endpoint returns JSON health payload and 404 for unknown routes', async () => {
  const config = makeConfig();
  const mockFetch = async (url) => {
    if (url.endsWith('/health')) {
      return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
    }
    return new Response(JSON.stringify({ models: [{ name: 'llama3.2:3b' }] }), { status: 200 });
  };

  const app = createApp(config, { fetchImpl: mockFetch });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const { port } = server.address();
    const healthRes = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(healthRes.status, 200);
    const body = await healthRes.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.dependencies.ollama.status, 'up');

    const missingRes = await fetch(`http://127.0.0.1:${port}/does-not-exist`);
    assert.equal(missingRes.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('loadConfig rejects invalid positive integer values', () => {
  assert.throws(
    () => loadConfig({ BACKEND_PORT: 'not-a-port' }, { loadEnvFile: false }),
    /Invalid positive integer/
  );
});
