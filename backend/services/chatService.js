import { ValidationError } from './contextValidator.js';

export function validateChatPayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ValidationError('Request body must be a JSON object');
  }
  if (typeof body.message !== 'string' || body.message.trim().length === 0) {
    throw new ValidationError('"message" must be a non-empty string');
  }
  const trimmed = body.message.trim();
  if (trimmed.length > 2000) {
    throw new ValidationError('"message" exceeds maximum length of 2000 characters');
  }
  return { message: trimmed };
}

export async function proxyChatStream({
  config,
  sessionId,
  message,
  res,
  fetchImpl = fetch
}) {
  if (!config.internalSharedSecret) {
    return res.status(503).json({ error: 'Internal shared secret is not configured' });
  }

  let upstream;
  try {
    upstream = await fetchImpl(`${config.aiServerUrl}/internal/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Secret': config.internalSharedSecret
      },
      body: JSON.stringify({ sessionId, message }),
      signal: AbortSignal.timeout(config.ollamaTimeoutMs || 30000)
    });
  } catch (err) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return res.status(isTimeout ? 504 : 502).json({
      error: isTimeout
        ? 'AI server timed out waiting for a reply'
        : 'AI server is unreachable. Make sure ai-server is running.'
    });
  }

  if (!upstream.ok || !upstream.body) {
    const errPayload = await upstream.json().catch(() => ({}));
    return res.status(upstream.status >= 400 ? upstream.status : 502).json({
      error: errPayload.detail || errPayload.error || `AI server error (HTTP ${upstream.status})`
    });
  }

  res.status(200);
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.flushHeaders?.();

  const reader = upstream.body.getReader();
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        res.write(Buffer.from(value));
      }
    }
    res.end();
  } catch (_err) {
    if (!res.writableEnded) {
      res.write(`${JSON.stringify({ type: 'error', error: 'Stream interrupted' })}\n`);
      res.end();
    }
  }
}
