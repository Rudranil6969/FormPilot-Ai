import crypto from 'node:crypto';

/**
 * Storage interface for FormPilot-AI sessions and form contexts.
 * Implement these methods to swap in Redis, SQLite, or Postgres later.
 */
export class SessionStore {
  async createSession() {
    throw new Error('Not implemented');
  }
  async getSession(_sessionId) {
    throw new Error('Not implemented');
  }
  async updateContext(_sessionId, _contextUpdate) {
    throw new Error('Not implemented');
  }
  async getContext(_sessionId) {
    throw new Error('Not implemented');
  }
  async createPairingCode(_sessionId) {
    throw new Error('Not implemented');
  }
  async linkCallByCode(_code, _callUuid, _clientKey) {
    throw new Error('Not implemented');
  }
  async getCallSession(_callUuid) {
    throw new Error('Not implemented');
  }
  async pruneExpired() {
    throw new Error('Not implemented');
  }
  close() {}
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest();
}

export class InMemorySessionStore extends SessionStore {
  constructor({
    sessionTtlSeconds = 3600,
    pairCodeTtlSeconds = 600,
    maxPairAttempts = 5,
    pairLockoutSeconds = 600,
    cleanupIntervalMs = 60000,
    nowFn = () => Date.now()
  } = {}) {
    super();
    this.sessionTtlMs = sessionTtlSeconds * 1000;
    this.pairCodeTtlMs = pairCodeTtlSeconds * 1000;
    this.maxPairAttempts = maxPairAttempts;
    this.pairLockoutMs = pairLockoutSeconds * 1000;
    this.nowFn = nowFn;
    this.sessions = new Map();
    this.pairingCodes = new Map();
    this.callLinks = new Map();
    this.failedPairAttempts = new Map();

    if (cleanupIntervalMs > 0) {
      this.cleanupTimer = setInterval(() => {
        void this.pruneExpired();
      }, cleanupIntervalMs);
      if (typeof this.cleanupTimer.unref === 'function') {
        this.cleanupTimer.unref();
      }
    } else {
      this.cleanupTimer = null;
    }
  }

  _isExpired(session) {
    return this.nowFn() >= session.expiresAt;
  }

  _touch(session) {
    session.expiresAt = this.nowFn() + this.sessionTtlMs;
    session.updatedAt = this.nowFn();
  }

  async createSession() {
    const sessionId = crypto.randomUUID();
    const token = crypto.randomBytes(32).toString('base64url');
    const now = this.nowFn();
    const expiresAt = now + this.sessionTtlMs;

    this.sessions.set(sessionId, {
      sessionId,
      tokenHash: hashToken(token),
      createdAt: now,
      updatedAt: now,
      expiresAt,
      contextSeq: 0,
      context: {
        pageUrl: '',
        pageTitle: '',
        fields: [],
        activeFieldId: null,
        activeFieldValue: null,
        updatedAt: null
      }
    });

    return {
      sessionId,
      token,
      expiresAt: new Date(expiresAt).toISOString()
    };
  }

  async getSession(sessionId) {
    const session = this.sessions.get(sessionId);
    if (!session) return null;
    if (this._isExpired(session)) {
      this.sessions.delete(sessionId);
      return null;
    }
    return session;
  }

  async verifySessionToken(sessionId, candidateToken) {
    if (!candidateToken || typeof candidateToken !== 'string') {
      return { valid: false, reason: 'missing_token' };
    }
    const session = await this.getSession(sessionId);
    if (!session) {
      return { valid: false, reason: 'not_found' };
    }
    const candidateHash = hashToken(candidateToken);
    if (candidateHash.length !== session.tokenHash.length) {
      return { valid: false, reason: 'invalid_token' };
    }
    const matches = crypto.timingSafeEqual(candidateHash, session.tokenHash);
    if (!matches) {
      return { valid: false, reason: 'invalid_token' };
    }
    this._touch(session);
    return { valid: true, session };
  }

  async updateContext(sessionId, { pageUrl, pageTitle, fields, activeFieldId, activeFieldValue, seq }) {
    const session = await this.getSession(sessionId);
    if (!session) return null;

    if (typeof seq === 'number' && seq <= session.contextSeq) {
      return {
        updated: false,
        reason: 'stale_sequence',
        seq: session.contextSeq,
        context: session.context
      };
    }

    const nextSeq = typeof seq === 'number' ? seq : session.contextSeq + 1;
    const nowIso = new Date(this.nowFn()).toISOString();

    session.contextSeq = nextSeq;
    session.context = {
      pageUrl,
      pageTitle,
      fields,
      activeFieldId,
      activeFieldValue,
      updatedAt: nowIso
    };
    this._touch(session);

    return {
      updated: true,
      seq: nextSeq,
      context: session.context
    };
  }

  async getContext(sessionId) {
    const session = await this.getSession(sessionId);
    if (!session) return null;
    return {
      sessionId: session.sessionId,
      seq: session.contextSeq,
      context: session.context,
      expiresAt: new Date(session.expiresAt).toISOString()
    };
  }

  async createPairingCode(sessionId) {
    const session = await this.getSession(sessionId);
    if (!session) return null;

    // Remove any previous active pairing code for this session
    for (const [existingCode, record] of this.pairingCodes.entries()) {
      if (record.sessionId === sessionId) {
        this.pairingCodes.delete(existingCode);
      }
    }

    let code = '';
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const candidate = String(crypto.randomInt(100000, 1000000));
      if (!this.pairingCodes.has(candidate)) {
        code = candidate;
        break;
      }
    }
    if (!code) {
      throw new Error('Unable to allocate unique pairing code');
    }

    const expiresAt = this.nowFn() + this.pairCodeTtlMs;
    this.pairingCodes.set(code, {
      code,
      sessionId,
      expiresAt,
      attempts: 0
    });
    this._touch(session);

    return {
      code,
      expiresAt: new Date(expiresAt).toISOString(),
      expiresInSeconds: Math.floor(this.pairCodeTtlMs / 1000)
    };
  }

  _checkAndRecordFailure(clientKey = 'global') {
    const now = this.nowFn();
    const record = this.failedPairAttempts.get(clientKey);
    if (!record || now >= record.resetAt) {
      this.failedPairAttempts.set(clientKey, { count: 1, resetAt: now + this.pairLockoutMs });
      return { locked: false, remaining: this.maxPairAttempts - 1 };
    }
    record.count += 1;
    if (record.count >= this.maxPairAttempts) {
      return { locked: true, remaining: 0 };
    }
    return { locked: false, remaining: this.maxPairAttempts - record.count };
  }

  _isPairLocked(clientKey = 'global') {
    const now = this.nowFn();
    const record = this.failedPairAttempts.get(clientKey);
    if (!record) return false;
    if (now >= record.resetAt) {
      this.failedPairAttempts.delete(clientKey);
      return false;
    }
    return record.count >= this.maxPairAttempts;
  }

  async linkCallByCode(code, callUuid, clientKey = 'global') {
    if (this._isPairLocked(clientKey)) {
      return { ok: false, reason: 'too_many_attempts' };
    }

    const normalizedCode = typeof code === 'string' ? code.trim() : '';
    const record = this.pairingCodes.get(normalizedCode);

    if (!record) {
      const status = this._checkAndRecordFailure(clientKey);
      return { ok: false, reason: status.locked ? 'too_many_attempts' : 'invalid_code' };
    }

    if (this.nowFn() >= record.expiresAt) {
      this.pairingCodes.delete(normalizedCode);
      const status = this._checkAndRecordFailure(clientKey);
      return { ok: false, reason: status.locked ? 'too_many_attempts' : 'expired_code' };
    }

    const session = await this.getSession(record.sessionId);
    if (!session) {
      this.pairingCodes.delete(normalizedCode);
      const status = this._checkAndRecordFailure(clientKey);
      return { ok: false, reason: status.locked ? 'too_many_attempts' : 'expired_code' };
    }

    // Single-use: consume the pairing code immediately
    this.pairingCodes.delete(normalizedCode);
    this.failedPairAttempts.delete(clientKey);
    this._touch(session);

    const normalizedUuid = callUuid.toLowerCase();
    this.callLinks.set(normalizedUuid, {
      sessionId: session.sessionId,
      expiresAt: session.expiresAt
    });

    return {
      ok: true,
      sessionId: session.sessionId,
      callUuid: normalizedUuid
    };
  }

  async getCallSession(callUuid) {
    const normalizedUuid = typeof callUuid === 'string' ? callUuid.toLowerCase() : '';
    const link = this.callLinks.get(normalizedUuid);
    if (!link) return null;
    const session = await this.getSession(link.sessionId);
    if (!session) {
      this.callLinks.delete(normalizedUuid);
      return null;
    }
    return this.getContext(session.sessionId);
  }

  async pruneExpired() {
    let removed = 0;
    const now = this.nowFn();
    for (const [id, session] of this.sessions.entries()) {
      if (now >= session.expiresAt) {
        this.sessions.delete(id);
        removed += 1;
      }
    }
    for (const [code, record] of this.pairingCodes.entries()) {
      if (now >= record.expiresAt) {
        this.pairingCodes.delete(code);
      }
    }
    for (const [uuid, link] of this.callLinks.entries()) {
      if (now >= link.expiresAt || !this.sessions.has(link.sessionId)) {
        this.callLinks.delete(uuid);
      }
    }
    for (const [key, record] of this.failedPairAttempts.entries()) {
      if (now >= record.resetAt) {
        this.failedPairAttempts.delete(key);
      }
    }
    return removed;
  }

  close() {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
  }
}
