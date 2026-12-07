import { and, desc, eq } from 'drizzle-orm';

import type {
  Opportunity,
  OpportunityDimension,
  OpportunityEvidence,
} from '@product-intelligence/contracts';

import type { DatabaseClient } from '../client.ts';
import { opportunities, opportunityEvidence, opportunityScores } from '../schema/index.ts';
import { nowIso, parseJson } from './json.ts';

export type UpsertOpportunityInput = Omit<Opportunity, 'createdAt'> & {
  createdAt?: string | undefined;
};

export interface UpsertOpportunityScoreInput {
  id: string;
  opportunityId: string;
  dimension: OpportunityDimension;
  score: number;
  weight?: number | undefined;
  confidence?: number | undefined;
  explanation?: string | undefined;
  evidenceIds?: string[] | undefined;
  createdAt?: string | undefined;
}

export interface AddOpportunityEvidenceInput {
  opportunityId: string;
  evidenceId: string;
  dimension: OpportunityDimension;
  weight?: number | undefined;
}

export interface OpportunityScoreRecord {
  id: string;
  opportunityId: string;
  dimension: OpportunityDimension;
  score: number;
  weight: number;
  confidence?: number | undefined;
  explanation?: string | undefined;
  evidenceIds: string[];
  createdAt: string;
}

type OpportunityRow = typeof opportunities.$inferSelect;
type OpportunityScoreRow = typeof opportunityScores.$inferSelect;
type OpportunityEvidenceRow = typeof opportunityEvidence.$inferSelect;

export class OpportunityRepository {
  constructor(private readonly db: DatabaseClient) {}

  upsert(input: UpsertOpportunityInput): Opportunity {
    const row = this.db
      .insert(opportunities)
      .values({
        id: input.id,
        nicheId: input.nicheId ?? null,
        name: input.name,
        description: input.description ?? null,
        targetMarketsJson: JSON.stringify(input.targetMarkets),
        platformsJson: JSON.stringify(input.platforms),
        status: input.status,
        score: input.score ?? null,
        confidence: input.confidence ?? null,
        createdAt: input.createdAt ?? nowIso(),
      })
      .onConflictDoUpdate({
        target: opportunities.id,
        set: {
          nicheId: input.nicheId ?? null,
          name: input.name,
          description: input.description ?? null,
          targetMarketsJson: JSON.stringify(input.targetMarkets),
          platformsJson: JSON.stringify(input.platforms),
          status: input.status,
          score: input.score ?? null,
          confidence: input.confidence ?? null,
        },
      })
      .returning()
      .get();

    return toOpportunity(row);
  }

  findById(id: string): Opportunity | undefined {
    const row = this.db.select().from(opportunities).where(eq(opportunities.id, id)).get();
    return row ? toOpportunity(row) : undefined;
  }

  listByStatus(status: string, limit = 50): Opportunity[] {
    return this.db
      .select()
      .from(opportunities)
      .where(eq(opportunities.status, status))
      .orderBy(desc(opportunities.score))
      .limit(limit)
      .all()
      .map(toOpportunity);
  }

  listByNiche(nicheId: string): Opportunity[] {
    return this.db
      .select()
      .from(opportunities)
      .where(eq(opportunities.nicheId, nicheId))
      .orderBy(desc(opportunities.score))
      .all()
      .map(toOpportunity);
  }

  saveScore(input: UpsertOpportunityScoreInput): OpportunityScoreRecord {
    const row = this.db
      .insert(opportunityScores)
      .values({
        id: input.id,
        opportunityId: input.opportunityId,
        dimension: input.dimension,
        score: input.score,
        weight: input.weight ?? 1,
        confidence: input.confidence ?? null,
        explanation: input.explanation ?? null,
        evidenceIdsJson: JSON.stringify(input.evidenceIds ?? []),
        createdAt: input.createdAt ?? nowIso(),
      })
      .onConflictDoUpdate({
        target: [opportunityScores.opportunityId, opportunityScores.dimension],
        set: {
          score: input.score,
          weight: input.weight ?? 1,
          confidence: input.confidence ?? null,
          explanation: input.explanation ?? null,
          evidenceIdsJson: JSON.stringify(input.evidenceIds ?? []),
        },
      })
      .returning()
      .get();

    return toScore(row);
  }

  listScores(opportunityId: string): OpportunityScoreRecord[] {
    return this.db
      .select()
      .from(opportunityScores)
      .where(eq(opportunityScores.opportunityId, opportunityId))
      .all()
      .map(toScore);
  }

  addEvidence(input: AddOpportunityEvidenceInput): void {
    this.db
      .insert(opportunityEvidence)
      .values({
        opportunityId: input.opportunityId,
        evidenceId: input.evidenceId,
        dimension: input.dimension,
        weight: input.weight ?? 1,
      })
      .onConflictDoNothing()
      .run();
  }

  listEvidence(opportunityId: string): OpportunityEvidence[] {
    return this.db
      .select()
      .from(opportunityEvidence)
      .where(eq(opportunityEvidence.opportunityId, opportunityId))
      .all()
      .map(toOpportunityEvidence);
  }

  findEvidence(
    opportunityId: string,
    evidenceId: string,
    dimension: OpportunityDimension,
  ): OpportunityEvidence | undefined {
    const row = this.db
      .select()
      .from(opportunityEvidence)
      .where(
        and(
          eq(opportunityEvidence.opportunityId, opportunityId),
          eq(opportunityEvidence.evidenceId, evidenceId),
          eq(opportunityEvidence.dimension, dimension),
        ),
      )
      .get();
    return row ? toOpportunityEvidence(row) : undefined;
  }
}

function toOpportunity(row: OpportunityRow): Opportunity {
  return {
    id: row.id,
    nicheId: row.nicheId ?? undefined,
    name: row.name,
    description: row.description ?? undefined,
    targetMarkets: parseJson<string[]>(row.targetMarketsJson, []),
    platforms: parseJson<string[]>(row.platformsJson, []),
    status: row.status,
    score: row.score ?? undefined,
    confidence: row.confidence ?? undefined,
    createdAt: row.createdAt,
  };
}

function toScore(row: OpportunityScoreRow): OpportunityScoreRecord {
  return {
    id: row.id,
    opportunityId: row.opportunityId,
    dimension: row.dimension as OpportunityDimension,
    score: row.score,
    weight: row.weight,
    confidence: row.confidence ?? undefined,
    explanation: row.explanation ?? undefined,
    evidenceIds: parseJson<string[]>(row.evidenceIdsJson, []),
    createdAt: row.createdAt,
  };
}

function toOpportunityEvidence(row: OpportunityEvidenceRow): OpportunityEvidence {
  return {
    opportunityId: row.opportunityId,
    evidenceId: row.evidenceId,
    dimension: row.dimension as OpportunityDimension,
    weight: row.weight,
  };
}
