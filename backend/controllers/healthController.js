import { getSystemHealth } from '../services/healthService.js';

export function createHealthController(config, deps = {}) {
  const getHealth = deps.getSystemHealth || getSystemHealth;

  return async function handleHealth(_req, res, next) {
    try {
      const report = await getHealth(config, deps);
      res.status(200).json(report);
    } catch (err) {
      next(err);
    }
  };
}
