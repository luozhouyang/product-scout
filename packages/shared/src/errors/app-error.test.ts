import { describe, expect, it } from 'vitest';

import { AppError, isAppError } from './app-error.ts';

describe('AppError', () => {
  it('keeps code and retryability', () => {
    const error = new AppError('RATE_LIMITED', 'slow down', { retryable: true });
    expect(isAppError(error)).toBe(true);
    expect(error.code).toBe('RATE_LIMITED');
    expect(error.retryable).toBe(true);
  });

  it('defaults to non-retryable and identifies itself', () => {
    const error = new AppError('INTERNAL_ERROR', 'boom');

    expect(error.name).toBe('AppError');
    expect(error.code).toBe('INTERNAL_ERROR');
    expect(error.retryable).toBe(false);
    expect(isAppError(error)).toBe(true);
    expect(isAppError(new Error('boom'))).toBe(false);
  });
});
