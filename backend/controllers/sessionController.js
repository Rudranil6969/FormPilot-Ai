import { validateContextPayload } from '../services/contextValidator.js';
import { proxyChatStream, validateChatPayload } from '../services/chatService.js';
import { requestProactiveSuggestion, validateSuggestPayload } from '../services/suggestService.js';

export function createSessionController(config, store, deps = {}) {
  const fetchImpl = deps.fetchImpl || fetch;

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
    },

    async chat(req, res, next) {
      try {
        const { message } = validateChatPayload(req.body);
        return await proxyChatStream({
          config,
          sessionId: req.params.id,
          message,
          res,
          fetchImpl
        });
      } catch (err) {
        return next(err);
      }
    },

    async pair(req, res, next) {
      try {
        const pairing = await store.createPairingCode(req.params.id);
        if (!pairing) {
          return res.status(404).json({ error: 'Session not found or expired' });
        }
        return res.status(201).json(pairing);
      } catch (err) {
        return next(err);
      }
    },

    async suggest(req, res, next) {
      try {
        const { fieldId, trigger } = validateSuggestPayload(req.body);
        const result = await requestProactiveSuggestion({
          config,
          store,
          sessionId: req.params.id,
          fieldId,
          trigger,
          fetchImpl
        });
        return res.status(result.status).json(result.body);
      } catch (err) {
        return next(err);
      }
    }
  };
}
