import express from 'express';
import { createHealthRouter } from './routes/healthRoutes.js';

export function createApp(config, deps = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.use('/health', createHealthRouter(config, deps));

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  app.use((err, _req, res, _next) => {
    const statusCode = Number.isInteger(err?.statusCode) ? err.statusCode : 500;
    const message = statusCode >= 500 ? 'Internal server error' : err.message;
    res.status(statusCode).json({ error: message });
  });

  return app;
}
