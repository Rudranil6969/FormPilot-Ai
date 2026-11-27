import { loadConfig } from './config.js';
import { createApp } from './app.js';

const config = loadConfig();
const app = createApp(config);

const server = app.listen(config.backendPort, config.backendHost, () => {
  console.log(`FormPilot-AI backend listening on http://${config.backendHost}:${config.backendPort}`);
});

function shutdown(signal) {
  console.log(`Received ${signal}, shutting down backend...`);
  app.locals.sessionStore?.close();
  server.close(() => process.exit(0));
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
