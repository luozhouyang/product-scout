import type { Opportunity } from '@product-scout/contracts';
import type {
  AddOpportunityEvidenceInput,
  AppendOpportunityScoreInput,
  OpportunityScoreRecord,
  UpsertOpportunityInput,
} from '@product-scout/database';
import { describe, expect, it } from 'vitest';

import {
  createOpportunityWriter,
  type OpportunityWriteRepositoryPort,
} from './opportunity-writer.ts';

function createRepository() {
  const written: UpsertOpportunityInput[] = [];
  const scores: AppendOpportunityScoreInput[] = [];
  const evidenceLinks: AddOpportunityEvidenceInput[] = [];
  const repository: OpportunityWriteRepositoryPort = {
    upsert: (input) => {
      written.push(input);
      return { ...input, createdAt: '2026-12-10T00:00:00.000Z' } as Opportunity;
    },
    saveScore: (input) => {
      scores.push(input);
      return {
        id: input.id,
        opportunityId: input.opportunityId,
        dimension: input.dimension,
        score: input.score,
        evidenceIds: [...(input.evidenceIds ?? [])],
        createdAt: '2026-12-10T00:00:00.000Z',
      } as OpportunityScoreRecord;
    },
    addEvidence: (input) => {
      evidenceLinks.push(input);
    },
  };
  return { repository, written, scores, evidenceLinks };
}

const baseInput = {
  researchId: 'r1',
  markets: ['US'],
  platforms: ['etsy'],
  evidenceIds: ['ev-1', 'ev-2'],
};

describe('createOpportunityWriter', () => {
  it('converts a 0–1 niche confidence into a 0–100 opportunity and demand score', () => {
    const { repository, written, scores } = createRepository();
    createOpportunityWriter(repository).persistOpportunities({
      ...baseInput,
      opportunities: [
        {
          id: 'op-1',
          name: 'Botanical wall art',
          confidence: 0.72,
        },
      ],
    });

    expect(written[0]?.score).toBe(72);
    expect(written[0]?.confidence).toBe(0.72);
    expect(scores).toHaveLength(1);
    expect(scores[0]).toMatchObject({ dimension: 'demand', score: 72, confidence: 0.72 });
  });

  it('keeps explicit 0–100 scores and clamps out-of-range values', () => {
    const { repository, written, scores } = createRepository();
    createOpportunityWriter(repository).persistOpportunities({
      ...baseInput,
      opportunities: [
        {
          id: 'op-1',
          name: 'Botanical wall art',
          score: 140,
          scores: [{ dimension: 'demand', score: -5, confidence: 0.5 }],
        },
      ],
    });

    expect(written[0]?.score).toBe(100);
    expect(scores[0]?.score).toBe(0);
  });

  it('omits the score for product-gap drafts that carry no confidence', () => {
    const { repository, written, scores } = createRepository();
    createOpportunityWriter(repository).persistOpportunities({
      ...baseInput,
      opportunities: [
        {
          id: 'op-gap',
          name: 'No framed prints under $20',
          description: 'Product gap for "wall art"',
        },
      ],
    });

    expect(written).toHaveLength(1);
    expect(written[0] !== undefined && 'score' in written[0]).toBe(false);
    expect(scores).toHaveLength(0);
  });
});
