import { Router } from 'express';
import { createHealthController } from '../controllers/healthController.js';

export function createHealthRouter(config, deps = {}) {
  const router = Router();
  const handleHealth = createHealthController(config, deps);
  router.get('/', handleHealth);
  return router;
}
