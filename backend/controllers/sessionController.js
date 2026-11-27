import { validateContextPayload } from '../services/contextValidator.js';

export function createSessionController(store) {
  return {
    async createSession(_req, res, next) {
      try {
        const created = await store.createSession();
        res.status(201).json(created);
      } catch (err) {
        next(err);
      }
    },

    async updateContext(req, res, next) {
      try {
        const validated = validateContextPayload(req.body);
        const result = await store.updateContext(req.params.id, validated);
        if (!result) {
          return res.status(404).json({ error: 'Session not found or expired' });
        }

        return res.status(200).json({
          ok: true,
          updated: result.updated,
          seq: result.seq,
          ...(result.reason ? { reason: result.reason } : {})
        });
      } catch (err) {
        return next(err);
      }
    },

    async getContext(req, res, next) {
      try {
        const record = await store.getContext(req.params.id);
        if (!record) {
          return res.status(404).json({ error: 'Session not found or expired' });
        }
        return res.status(200).json(record);
      } catch (err) {
        return next(err);
      }
    }
  };
}
