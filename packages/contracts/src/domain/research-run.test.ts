import { describe, expect, it } from 'vitest';

import {
  ResearchArtifactSchema,
  ResearchContextSchema,
  ResearchCriticReportSchema,
  ResearchPublishResultSchema,
  ResearchRunSchema,
} from './research-run.ts';

describe('research run contracts', () => {
  it('parses a run with defaults', () => {
    const run = ResearchRunSchema.parse({
      id: 'r1',
      objective: 'find low-competition wall art',
      markets: ['US'],
      platforms: ['etsy'],
      constraints: { minMargin: 0.3 },
      status: 'open',
      createdAt: '2026-12-10T00:00:00.000Z',
    });
    expect(run.objective).toBe('find low-competition wall art');
    expect(run.sessionId).toBeUndefined();
  });

  it('rejects an artifact without an input hash', () => {
    expect(() =>
      ResearchArtifactSchema.parse({
        id: 'a1',
        researchId: 'r1',
        kind: 'competition',
        scope: {},
        output: {},
        evidenceIds: [],
        unknowns: [],
        status: 'fresh',
        computedAt: '2026-12-10T00:00:00.000Z',
      }),
    ).toThrow();
  });

  it('parses context and critic payloads', () => {
    const context = ResearchContextSchema.parse({
      research: ResearchRunSchema.parse({
        id: 'r1',
        objective: 'x',
        markets: [],
        platforms: [],
        constraints: {},
        status: 'open',
        createdAt: '2026-12-10T00:00:00.000Z',
      }),
      coverage: { listings: 10, priced: 0.9, sellers: 4, observationPoints: 2, reviews: 12 },
      unknowns: ['sales'],
      gaps: [],
      artifacts: [],
      notes: [],
      budget: { toolCalls: 3, collections: 1, elapsedMs: 1000 },
    });
    expect(context.coverage.listings).toBe(10);

    const critic = ResearchCriticReportSchema.parse({
      findings: [{ code: 'small_sample', severity: 'warning', message: 'only 10 listings' }],
      checkedAt: '2026-12-10T00:00:00.000Z',
    });
    expect(critic.findings[0]?.code).toBe('small_sample');

    const publish = ResearchPublishResultSchema.parse({
      status: 'inconclusive',
      reportId: 'rep1',
      filePath: '/reports/rep1.md',
      confidence: 0.4,
      unknowns: ['seasonality'],
      nextDataToCollect: ['second observation after 14 days'],
      findings: [],
    });
    expect(publish.status).toBe('inconclusive');
  });
});
