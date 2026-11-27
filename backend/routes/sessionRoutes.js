import { Router } from 'express';
import { createSessionController } from '../controllers/sessionController.js';
import { createInternalAuthMiddleware, createSessionAuthMiddleware } from '../middleware/auth.js';

export function createSessionRouter(config, store) {
  const router = Router();
  const controller = createSessionController(store);
  const requireSessionAuth = createSessionAuthMiddleware(store);
  const requireInternalSecret = createInternalAuthMiddleware(config);

  router.post('/', controller.createSession);
  router.put('/:id/context', requireSessionAuth, controller.updateContext);
  router.get('/:id/context', requireInternalSecret, controller.getContext);

  return router;
}
