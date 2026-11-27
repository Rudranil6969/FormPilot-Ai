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
  async pruneExpired() {
    throw new Error('Not implemented');
  }
  close() {}
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest();
}

export class InMemorySessionStore extends SessionStore {
  constructor({ sessionTtlSeconds = 3600, cleanupIntervalMs = 60000, nowFn = () => Date.now() } = {}) {
    super();
    this.sessionTtlMs = sessionTtlSeconds * 1000;
    this.nowFn = nowFn;
    this.sessions = new Map();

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

  async pruneExpired() {
    let removed = 0;
    const now = this.nowFn();
    for (const [id, session] of this.sessions.entries()) {
      if (now >= session.expiresAt) {
        this.sessions.delete(id);
        removed += 1;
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
