import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_ENV_PATH = path.resolve(__dirname, '../.env');

function parsePositiveInt(value, fallback, name) {
  if (value === undefined || value === '') {
    return fallback;
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid positive integer for ${name}: "${value}"`);
  }
  return parsed;
}

function stripTrailingSlash(url) {
  return url.replace(/\/+$/, '');
}

export function loadConfig(env = process.env, { loadEnvFile = true } = {}) {
  if (loadEnvFile) {
    dotenv.config({ path: ROOT_ENV_PATH });
  }

  return Object.freeze({
    nodeEnv: env.NODE_ENV || 'development',
    backendHost: env.BACKEND_HOST || '127.0.0.1',
    backendPort: parsePositiveInt(env.BACKEND_PORT, 3000, 'BACKEND_PORT'),
    aiServerUrl: stripTrailingSlash(env.AI_SERVER_URL || 'http://127.0.0.1:8000'),
    ollamaUrl: stripTrailingSlash(env.OLLAMA_URL || 'http://127.0.0.1:11434'),
    ollamaModel: env.OLLAMA_MODEL || 'llama3.2:3b',
    ollamaTimeoutMs: parsePositiveInt(env.OLLAMA_TIMEOUT_MS, 30000, 'OLLAMA_TIMEOUT_MS'),
    healthCheckTimeoutMs: parsePositiveInt(
      env.HEALTH_CHECK_TIMEOUT_MS,
      2000,
      'HEALTH_CHECK_TIMEOUT_MS'
    ),
    internalSharedSecret: env.INTERNAL_SHARED_SECRET || '',
    extensionOrigin: env.EXTENSION_ORIGIN || '',
    sessionTtlSeconds: parsePositiveInt(env.SESSION_TTL_SECONDS, 3600, 'SESSION_TTL_SECONDS'),
    pairCodeTtlSeconds: parsePositiveInt(env.PAIR_CODE_TTL_SECONDS, 600, 'PAIR_CODE_TTL_SECONDS')
  });
}
