import { describe, expect, it } from 'vitest';

import { AppError, isAppError } from './app-error.ts';

describe('AppError', () => {
  it('keeps code and retryability', () => {
    const error = new AppError('RATE_LIMITED', 'slow down', { retryable: true });
    expect(isAppError(error)).toBe(true);
    expect(error.code).toBe('RATE_LIMITED');
    expect(error.retryable).toBe(true);
  });
});
