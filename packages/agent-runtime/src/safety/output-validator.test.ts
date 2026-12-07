import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { safeValidateAgentOutput, validateAgentOutput } from './output-validator.ts';

const ReportSchema = z.object({
  title: z.string().min(1),
  confidence: z.number().min(0).max(1),
  evidenceIds: z.array(z.string().min(1)).min(1),
});

describe('validateAgentOutput', () => {
  it('returns parsed output for valid data', () => {
    const parsed = validateAgentOutput(ReportSchema, {
      title: 'Report',
      confidence: 0.8,
      evidenceIds: ['e1'],
    });

    expect(parsed).toEqual({ title: 'Report', confidence: 0.8, evidenceIds: ['e1'] });
  });

  it('throws AGENT_ERROR for invalid output and carries only safe diagnostics', () => {
    try {
      validateAgentOutput(ReportSchema, {
        title: '',
        confidence: 2,
        evidenceIds: [],
        secret: 'sk-live-should-not-be-logged',
      });
      throw new Error('expected validation to fail');
    } catch (error) {
      expect(error).toMatchObject({ code: 'AGENT_ERROR' });
      const context = (error as { context?: Record<string, unknown> }).context;
      expect(context?.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ path: 'title' }),
          expect.objectContaining({ path: 'confidence' }),
          expect.objectContaining({ path: 'evidenceIds' }),
        ]),
      );
      expect(JSON.stringify(error)).not.toContain('sk-live-should-not-be-logged');
    }
  });

  it('does not execute or return any partial output on failure', () => {
    let applied = false;
    const apply = (value: unknown): void => {
      const report = validateAgentOutput(ReportSchema, value);
      applied = report.title.length > 0;
    };

    expect(() => apply({ title: 'ok' })).toThrow();
    expect(applied).toBe(false);
  });

  it('offers a non-throwing result for callers that need it', () => {
    const result = safeValidateAgentOutput(ReportSchema, { title: 'ok' });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('AGENT_ERROR');
    }
  });
});
