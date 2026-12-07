import { describe, expect, it } from 'vitest';

import { classifyTrend } from './trend.ts';

describe('classifyTrend', () => {
  it('classifies a declining series', () => {
    expect(
      classifyTrend([
        { observedAt: '2026-09-01T00:00:00.000Z', value: 35 },
        { observedAt: '2026-10-01T00:00:00.000Z', value: 20 },
        { observedAt: '2026-11-01T00:00:00.000Z', value: 10 },
      ]),
    ).toBe('declining');
  });

  it('classifies a flat series as stable', () => {
    expect(
      classifyTrend([
        { observedAt: '2026-09-01T00:00:00.000Z', value: 10 },
        { observedAt: '2026-10-01T00:00:00.000Z', value: 12 },
        { observedAt: '2026-11-01T00:00:00.000Z', value: 10 },
      ]),
    ).toBe('stable');
  });

  it('returns unknown for an empty series', () => {
    expect(classifyTrend([])).toBe('unknown');
  });

  it('sorts observations by time before fitting', () => {
    expect(
      classifyTrend([
        { observedAt: '2026-11-01T00:00:00.000Z', value: 35 },
        { observedAt: '2026-09-01T00:00:00.000Z', value: 10 },
        { observedAt: '2026-10-01T00:00:00.000Z', value: 20 },
      ]),
    ).toBe('rising');
  });

  it('returns unknown when all observations share one timestamp', () => {
    expect(
      classifyTrend([
        { observedAt: '2026-11-01T00:00:00.000Z', value: 10 },
        { observedAt: '2026-11-01T00:00:00.000Z', value: 20 },
      ]),
    ).toBe('unknown');
  });
});
