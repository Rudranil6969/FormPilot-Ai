import crypto from 'node:crypto';

const PLACEHOLDER_EXTENSION_ORIGIN = 'chrome-extension://replace-with-extension-id';
const CHROME_EXTENSION_ORIGIN_RE = /^chrome-extension:\/\/[a-p]{32}$/;

function isAllowedExtensionOrigin(origin, configuredOrigin) {
  if (!origin || typeof origin !== 'string') return false;

  if (configuredOrigin && configuredOrigin !== PLACEHOLDER_EXTENSION_ORIGIN) {
    const allowedList = configuredOrigin
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    return allowedList.includes(origin);
  }

  return CHROME_EXTENSION_ORIGIN_RE.test(origin);
}

export function createExtensionCorsMiddleware(config) {
  return function extensionCors(req, res, next) {
    const origin = req.headers.origin;

    if (!origin) {
      return next();
    }

    if (!isAllowedExtensionOrigin(origin, config.extensionOrigin)) {
      return res.status(403).json({ error: 'Origin not allowed' });
    }

    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }

    return next();
  };
}

export function createSessionAuthMiddleware(store) {
  return async function requireSessionAuth(req, res, next) {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Missing bearer session token' });
    }

    const token = authHeader.slice('Bearer '.length).trim();
    const sessionId = req.params.id;
    const verification = await store.verifySessionToken(sessionId, token);

    if (!verification.valid) {
      if (verification.reason === 'not_found') {
        return res.status(404).json({ error: 'Session not found or expired' });
      }
      return res.status(401).json({ error: 'Invalid session token' });
    }

    req.session = verification.session;
    return next();
  };
}

export function createInternalAuthMiddleware(config) {
  return function requireInternalSecret(req, res, next) {
    const configured = config.internalSharedSecret || '';
    if (!configured) {
      return res.status(503).json({ error: 'Internal shared secret is not configured' });
    }

    const provided = req.headers['x-internal-secret'];
    if (typeof provided !== 'string' || provided.length === 0) {
      return res.status(401).json({ error: 'Missing internal secret' });
    }

    const a = Buffer.from(configured, 'utf8');
    const b = Buffer.from(provided, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ error: 'Invalid internal secret' });
    }

    return next();
  };
}
