import { Router } from 'express';
import { createPhoneController } from '../controllers/phoneController.js';
import { createInternalAuthMiddleware } from '../middleware/auth.js';

export function createPhoneRouter(config, store) {
  const router = Router();
  const controller = createPhoneController(store);
  const requireInternalSecret = createInternalAuthMiddleware(config);

  router.post('/link', requireInternalSecret, controller.linkCall);
  router.get('/calls/:callUuid', requireInternalSecret, controller.getCallContext);

  return router;
}
