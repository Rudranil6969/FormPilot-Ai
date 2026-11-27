import express from 'express';
import { createExtensionCorsMiddleware } from './middleware/auth.js';
import { InMemorySessionStore } from './models/sessionStore.js';
import { createHealthRouter } from './routes/healthRoutes.js';
import { createPhoneRouter } from './routes/phoneRoutes.js';
import { createSessionRouter } from './routes/sessionRoutes.js';

export function createApp(config, deps = {}) {
  const app = express();
  const store =
    deps.sessionStore ||
    new InMemorySessionStore({
      sessionTtlSeconds: config.sessionTtlSeconds,
      pairCodeTtlSeconds: config.pairCodeTtlSeconds
    });

  app.locals.sessionStore = store;
  app.disable('x-powered-by');
  app.use(createExtensionCorsMiddleware(config));
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false }));

  app.use('/health', createHealthRouter(config, deps));
  app.use('/api/sessions', createSessionRouter(config, store, deps));
  app.use('/api/phone', createPhoneRouter(config, store));

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  app.use((err, _req, res, _next) => {
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON payload' });
    }
    const statusCode = Number.isInteger(err?.statusCode) ? err.statusCode : 500;
    const message = statusCode >= 500 ? 'Internal server error' : err.message;
    return res.status(statusCode).json({ error: message });
  });

  return app;
}
