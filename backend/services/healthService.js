function formatError(err) {
  if (!err) return 'Unknown error';
  if (err.name === 'TimeoutError' || err.name === 'AbortError') {
    return 'Request timed out';
  }
  return err.cause?.code || err.message || 'Connection failed';
}

export async function checkAiServer({ aiServerUrl, timeoutMs, fetchImpl = fetch }) {
  const url = `${aiServerUrl}/health`;
  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs)
    });

    if (!response.ok) {
      return {
        status: 'down',
        url: aiServerUrl,
        error: `HTTP ${response.status}`
      };
    }

    const payload = await response.json();
    return {
      status: 'up',
      url: aiServerUrl,
      reportedStatus: payload?.status || 'unknown',
      error: null
    };
  } catch (err) {
    return {
      status: 'down',
      url: aiServerUrl,
      error: formatError(err)
    };
  }
}

export async function checkOllama({ ollamaUrl, ollamaModel, timeoutMs, fetchImpl = fetch }) {
  const url = `${ollamaUrl}/api/tags`;
  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs)
    });

    if (!response.ok) {
      return {
        status: 'down',
        url: ollamaUrl,
        configuredModel: ollamaModel,
        modelAvailable: false,
        error: `HTTP ${response.status}`
      };
    }

    const payload = await response.json();
    const models = Array.isArray(payload?.models) ? payload.models : [];
    const modelAvailable = models.some(
      (model) => model?.name === ollamaModel || model?.model === ollamaModel
    );

    return {
      status: 'up',
      url: ollamaUrl,
      configuredModel: ollamaModel,
      modelAvailable,
      error: null
    };
  } catch (err) {
    return {
      status: 'down',
      url: ollamaUrl,
      configuredModel: ollamaModel,
      modelAvailable: false,
      error: formatError(err)
    };
  }
}

export async function getSystemHealth(config, { fetchImpl = fetch } = {}) {
  const [aiServer, ollama] = await Promise.all([
    checkAiServer({
      aiServerUrl: config.aiServerUrl,
      timeoutMs: config.healthCheckTimeoutMs,
      fetchImpl
    }),
    checkOllama({
      ollamaUrl: config.ollamaUrl,
      ollamaModel: config.ollamaModel,
      timeoutMs: config.healthCheckTimeoutMs,
      fetchImpl
    })
  ]);

  const status = aiServer.status === 'up' && ollama.status === 'up' ? 'ok' : 'degraded';

  return {
    service: 'backend',
    status,
    timestamp: new Date().toISOString(),
    dependencies: {
      backend: { status: 'up' },
      aiServer,
      ollama
    }
  };
}
