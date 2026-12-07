import pino, { type Logger } from 'pino';

const DEFAULT_LOG_LEVEL = process.env.NODE_ENV === 'development' ? 'debug' : 'info';

export function createLogger(): Logger {
  return pino({
    name: 'product-intelligence',
    level: process.env.PI_LOG_LEVEL ?? DEFAULT_LOG_LEVEL,
    base: null,
  });
}
