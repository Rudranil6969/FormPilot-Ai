const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAIR_CODE_RE = /^\d{6}$/;

export function createPhoneController(store) {
  return {
    async linkCall(req, res, next) {
      try {
        const body = req.body || {};
        const code = typeof body.code === 'string' ? body.code.trim() : '';
        const callUuid = typeof body.callUuid === 'string' ? body.callUuid.trim() : '';

        if (!PAIR_CODE_RE.test(code)) {
          return res.status(400).json({ error: 'Pairing code must be a 6-digit number' });
        }
        if (!UUID_RE.test(callUuid)) {
          return res.status(400).json({ error: 'callUuid must be a valid RFC 4122 UUID' });
        }

        const clientKey = req.ip || 'asterisk';
        const result = await store.linkCallByCode(code, callUuid, clientKey);

        if (!result.ok) {
          if (result.reason === 'too_many_attempts') {
            return res.status(429).json({ error: 'Too many invalid pairing attempts. Try again later.' });
          }
          if (result.reason === 'expired_code') {
            return res.status(400).json({ error: 'Pairing code has expired. Generate a new code in Chrome.' });
          }
          return res.status(400).json({ error: 'Invalid pairing code' });
        }

        return res.status(200).json({
          ok: true,
          sessionId: result.sessionId,
          callUuid: result.callUuid
        });
      } catch (err) {
        return next(err);
      }
    },

    async getCallContext(req, res, next) {
      try {
        const callUuid = req.params.callUuid;
        if (!UUID_RE.test(callUuid)) {
          return res.status(400).json({ error: 'Invalid callUuid' });
        }

        const record = await store.getCallSession(callUuid);
        if (!record) {
          return res.status(404).json({ error: 'Call UUID is not linked to an active session' });
        }

        return res.status(200).json(record);
      } catch (err) {
        return next(err);
      }
    }
  };
}
