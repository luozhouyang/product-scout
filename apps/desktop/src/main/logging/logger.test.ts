import { describe, expect, it } from 'vitest';

import { createLogger, redactForLog } from './logger';

function memoryDestination(): { lines: string[]; write: (chunk: string) => boolean } {
  const lines: string[] = [];
  return {
    lines,
    write(chunk: string): boolean {
      lines.push(chunk);
      return true;
    },
  };
}

describe('redactForLog', () => {
  it('removes api keys, authorization headers, tokens and cookies', () => {
    const value = redactForLog({
      apiKey: 'sk-secret',
      headers: { authorization: 'Bearer secret', cookie: 'session=abc' },
      nested: { token: 'nested-token', password: 'hunter2' },
      safe: 'visible',
    });

    const serialized = JSON.stringify(value);
    expect(serialized).not.toContain('sk-secret');
    expect(serialized).not.toContain('Bearer secret');
    expect(serialized).not.toContain('session=abc');
    expect(serialized).not.toContain('nested-token');
    expect(serialized).not.toContain('hunter2');
    expect(serialized).toContain('visible');
    expect(serialized).toContain('[REDACTED]');
  });

  it('redacts deeply nested credentials and raw page content', () => {
    const value = redactForLog({
      page: {
        html: '<html>full page</html>',
        pageContent: 'entire extracted page',
        body: 'secret body',
      },
      results: [{ apiKey: 'sk-in-array' }, { title: 'kept' }],
    });

    const serialized = JSON.stringify(value);
    expect(serialized).not.toContain('full page');
    expect(serialized).not.toContain('entire extracted page');
    expect(serialized).not.toContain('secret body');
    expect(serialized).not.toContain('sk-in-array');
    expect(serialized).toContain('kept');
  });

  it('sanitizes Error instances to code, message and retryable without a stack', () => {
    const error = Object.assign(new Error('page blocked for https://secret.example'), {
      code: 'EXTRACTION_FAILED',
      retryable: true,
      apiKey: 'sk-error-secret',
    });

    const value = redactForLog({ err: error, safe: 'visible' });
    const serialized = JSON.stringify(value);

    expect(serialized).not.toContain('sk-error-secret');
    expect(serialized).not.toContain('at Object.');
    expect(serialized).toContain('EXTRACTION_FAILED');
    expect(value).toMatchObject({ err: { retryable: true } });
  });

  it('handles circular references without throwing', () => {
    const value: Record<string, unknown> = { safe: 'visible' };
    value.self = value;

    expect(() => redactForLog(value)).not.toThrow();
    expect(JSON.stringify(redactForLog(value))).toContain('[Circular]');
  });
});

describe('createLogger', () => {
  it('writes ISO timestamps, no pid base and child logger fields', () => {
    const destination = memoryDestination();
    const logger = createLogger({
      logsDir: '/tmp/product-intelligence-test',
      level: 'debug',
      destination,
    });

    const child = logger.child({
      module: 'ipc',
      taskId: 'task-1',
      connectorId: 'etsy',
      correlationId: 'corr-1',
      errorCode: 'EXTRACTION_FAILED',
    });
    child.error({ apiKey: 'sk-secret', nested: { token: 'token-value' } }, 'handler failed');

    const line = destination.lines.join('');
    expect(line).not.toContain('sk-secret');
    expect(line).not.toContain('token-value');

    const record = JSON.parse(line) as Record<string, unknown>;
    expect(record['timestamp']).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(record).not.toHaveProperty('pid');
    expect(record).not.toHaveProperty('hostname');
    expect(record).toMatchObject({
      module: 'ipc',
      taskId: 'task-1',
      connectorId: 'etsy',
      correlationId: 'corr-1',
      errorCode: 'EXTRACTION_FAILED',
      msg: 'handler failed',
    });
    expect(record['apiKey']).toBe('[REDACTED]');
    expect(record['nested']).toMatchObject({ token: '[REDACTED]' });
  });

  it('sanitizes logged errors and applies a module child logger', () => {
    const destination = memoryDestination();
    const logger = createLogger({
      logsDir: '/tmp/product-intelligence-test',
      level: 'debug',
      module: 'collection',
      destination,
    });

    const error = Object.assign(new Error('Bearer abcdef123456'), {
      code: 'RATE_LIMITED',
      retryable: true,
    });
    logger.warn({ err: error }, 'connector failed');

    const record = JSON.parse(destination.lines.join('')) as Record<string, unknown>;
    expect(record['module']).toBe('collection');
    expect(record['err']).toMatchObject({
      code: 'RATE_LIMITED',
      retryable: true,
    });
    expect(JSON.stringify(record)).not.toContain('abcdef123456');
    expect(JSON.stringify(record)).not.toContain('at ');
  });
});
