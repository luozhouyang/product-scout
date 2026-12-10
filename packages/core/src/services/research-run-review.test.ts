import { describe, expect, it } from 'vitest';

import type { ResearchArtifact, ResearchCoverage } from '@product-scout/contracts';

import { checkPublishable, reviewRun } from './research-run-review.ts';

const coverage: ResearchCoverage = {
  listings: 30,
  priced: 1,
  sellers: 8,
  observationPoints: 2,
  reviews: 10,
};
const artifact = (over: Partial<ResearchArtifact> = {}): ResearchArtifact => ({
  id: 'a1',
  researchId: 'r1',
  kind: 'competition',
  scope: { query: 'wall art' },
  output: { ok: true },
  evidenceIds: ['ev-1'],
  unknowns: [],
  inputHash: 'h1',
  status: 'fresh',
  computedAt: '2026-12-10T00:00:00.000Z',
  ...over,
});

const base = {
  coverage,
  artifacts: [artifact()],
  notes: [],
  objective: 'wall art',
  budget: { toolCalls: 3, collections: 1, elapsedMs: 1000 },
};

describe('research review', () => {
  it('flags stale and unsupported artifacts', () => {
    const report = reviewRun({
      ...base,
      artifacts: [artifact({ status: 'stale' }), artifact({ id: 'a2', evidenceIds: [] })],
    });
    expect(report.findings.map((f) => f.code)).toEqual(['stale_artifact', 'unsupported_claim']);
  });

  it('flags a contradiction between a note and the data', () => {
    const report = reviewRun({
      ...base,
      coverage: { ...coverage, observationPoints: 1 },
      notes: [
        {
          id: 'n1',
          researchId: 'r1',
          kind: 'finding',
          content: '需求在增长',
          evidenceIds: [],
          createdAt: '2026-12-10T00:00:00.000Z',
        },
      ],
    });
    expect(report.findings.some((f) => f.code === 'contradiction')).toBe(true);
  });

  it('refuses to publish stale artifacts unless inconclusive', () => {
    const refused = checkPublishable({
      ...base,
      artifacts: [artifact({ status: 'stale' })],
      allowInconclusive: false,
    });
    expect(refused.ok).toBe(false);
    const allowed = checkPublishable({
      ...base,
      artifacts: [artifact({ status: 'stale' })],
      allowInconclusive: true,
    });
    expect(allowed.ok).toBe(true);
    if (allowed.ok) expect(allowed.unknowns).toContain('stale_artifacts');
  });

  it('publishes when every used artifact has evidence', () => {
    const check = checkPublishable({ ...base, allowInconclusive: false });
    expect(check.ok).toBe(true);
    if (check.ok) expect(check.confidence).toBeGreaterThan(0);
  });
});
