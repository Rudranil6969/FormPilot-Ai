import { ValidationError } from './contextValidator.js';

const ALLOWED_TRIGGERS = new Set(['validation_error', 'long_idle', 'repeated_edits']);

export function validateSuggestPayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ValidationError('Request body must be a JSON object');
  }
  if (typeof body.fieldId !== 'string' || body.fieldId.trim().length === 0) {
    throw new ValidationError('"fieldId" must be a non-empty string');
  }
  if (typeof body.trigger !== 'string' || !ALLOWED_TRIGGERS.has(body.trigger)) {
    throw new ValidationError('"trigger" must be validation_error, long_idle, or repeated_edits');
  }
  return {
    fieldId: body.fieldId.trim().slice(0, 128),
    trigger: body.trigger
  };
}

export async function requestProactiveSuggestion({
  config,
  store,
  sessionId,
  fieldId,
  trigger,
  fetchImpl = fetch
}) {
  if (!config.internalSharedSecret) {
    return { status: 503, body: { error: 'Internal shared secret is not configured' } };
  }

  const record = await store.getContext(sessionId);
  if (!record) {
    return { status: 404, body: { error: 'Session not found or expired' } };
  }

  const fields = Array.isArray(record.context?.fields) ? record.context.fields : [];
  const target = fields.find((f) => f && f.fieldId === fieldId);
  if (!target || target.sensitive) {
    return { status: 400, body: { error: 'Target field not found or is sensitive' } };
  }

  let upstream;
  try {
    upstream = await fetchImpl(`${config.aiServerUrl}/internal/suggest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Secret': config.internalSharedSecret
      },
      body: JSON.stringify({ sessionId, fieldId, trigger }),
      signal: AbortSignal.timeout(config.ollamaTimeoutMs || 30000)
    });
  } catch (err) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return {
      status: isTimeout ? 504 : 502,
      body: {
        error: isTimeout
          ? 'AI server timed out generating suggestion'
          : 'AI server is unreachable'
      }
    };
  }

  const payload = await upstream.json().catch(() => ({}));
  if (!upstream.ok) {
    return {
      status: upstream.status >= 400 ? upstream.status : 502,
      body: { error: payload.detail || payload.error || `AI server error (HTTP ${upstream.status})` }
    };
  }

  return {
    status: 200,
    body: {
      fieldId,
      trigger,
      suggestion: payload.suggestion || ''
    }
  };
}
