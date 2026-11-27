import { Router } from 'express';
import { createSessionController } from '../controllers/sessionController.js';
import { createInternalAuthMiddleware, createSessionAuthMiddleware } from '../middleware/auth.js';

export function createSessionRouter(config, store, deps = {}) {
  const router = Router();
  const controller = createSessionController(config, store, deps);
  const requireSessionAuth = createSessionAuthMiddleware(store);
  const requireInternalSecret = createInternalAuthMiddleware(config);

  router.post('/', controller.createSession);
  router.put('/:id/context', requireSessionAuth, controller.updateContext);
  router.get('/:id/context', requireInternalSecret, controller.getContext);
  router.post('/:id/chat', requireSessionAuth, controller.chat);
  router.post('/:id/suggest', requireSessionAuth, controller.suggest);
  router.post('/:id/pair', requireSessionAuth, controller.pair);

  return router;
}
