import type { Opportunity, OpportunityDimension } from '@product-scout/contracts';
import type {
  AddOpportunityEvidenceInput,
  AppendOpportunityScoreInput,
  OpportunityScoreRecord,
  UpsertOpportunityInput,
} from '@product-scout/database';
import { newId } from '@product-scout/shared';

import type { OpportunityWriterPort } from './research-run-service.ts';

export type {
  AddOpportunityEvidenceInput,
  AppendOpportunityScoreInput,
  UpsertOpportunityInput,
} from '@product-scout/database';

/** Write surface the discovery persistence adapter needs from the repository. */
export interface OpportunityWriteRepositoryPort {
  upsert(input: UpsertOpportunityInput): Opportunity;
  saveScore(input: AppendOpportunityScoreInput): OpportunityScoreRecord;
  addEvidence(input: AddOpportunityEvidenceInput): void;
}

export interface PersistOpportunityScoreDraft {
  dimension: OpportunityDimension;
  score: number;
  weight?: number | undefined;
  confidence?: number | undefined;
  explanation?: string | undefined;
  evidenceIds?: readonly string[] | undefined;
}

export interface PersistOpportunityEvidenceDraft {
  evidenceId: string;
  dimension: OpportunityDimension;
  weight?: number | undefined;
}

/**
 * Mapped discovery output. The tool maps its own analysis into this shape and
 * the adapter below is the only code that touches the opportunity repository.
 */
export interface PersistOpportunityDraft {
  id: string;
  nicheId?: string | undefined;
  name: string;
  description?: string | undefined;
  /** Defaults to the run's markets when the tool cannot know them. */
  targetMarkets?: readonly string[] | undefined;
  /** Defaults to the run's platforms when the tool cannot know them. */
  platforms?: readonly string[] | undefined;
  status?: string | undefined;
  score?: number | undefined;
  confidence?: number | undefined;
  scores?: readonly PersistOpportunityScoreDraft[] | undefined;
  evidence?: readonly PersistOpportunityEvidenceDraft[] | undefined;
}

/**
 * Discovery tools report demand signals against the run markets, which maps
 * to the existing `demand` dimension rather than an out-of-contract label.
 */
const DEMAND_DIMENSION: OpportunityDimension = 'demand';

/** Opportunity scores are 0–100; inputs outside the range are clamped. */
function clampScore(score: number): number {
  return Math.min(100, Math.max(0, Math.round(score)));
}

/** Discovery analytics report confidence on 0–1; opportunity scores are 0–100. */
function scoreFromConfidence(confidence: number): number {
  return clampScore(confidence * 100);
}

function isDraft(value: unknown): value is PersistOpportunityDraft {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record['id'] === 'string' &&
    record['id'].length > 0 &&
    typeof record['name'] === 'string' &&
    record['name'].length > 0
  );
}

function isScoreDraft(value: unknown): value is PersistOpportunityScoreDraft {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return typeof record['dimension'] === 'string' && typeof record['score'] === 'number';
}

function isEvidenceDraft(value: unknown): value is PersistOpportunityEvidenceDraft {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return typeof record['evidenceId'] === 'string' && typeof record['dimension'] === 'string';
}

/**
 * Adapts mapped discovery output to the append-only opportunity tables.
 *
 * Every candidate is upserted by its caller-provided id, gets its score
 * snapshots appended and its evidence links added. Run markets/platforms fill
 * in when the tool did not carry them.
 */
export function createOpportunityWriter(
  repository: OpportunityWriteRepositoryPort,
): OpportunityWriterPort {
  return {
    persistOpportunities({ markets, platforms, opportunities, evidenceIds }) {
      for (const raw of opportunities) {
        if (!isDraft(raw)) {
          continue;
        }
        const draft = raw;
        // A draft may carry a 0–100 score or only a 0–1 confidence. Missing
        // both (e.g. deterministic product gaps) leaves the score unset
        // rather than fabricating a zero.
        const opportunityScore =
          draft.score !== undefined
            ? clampScore(draft.score)
            : draft.confidence === undefined
              ? undefined
              : scoreFromConfidence(draft.confidence);
        repository.upsert({
          id: draft.id,
          ...(draft.nicheId === undefined ? {} : { nicheId: draft.nicheId }),
          name: draft.name,
          ...(draft.description === undefined ? {} : { description: draft.description }),
          targetMarkets: [...(draft.targetMarkets ?? markets)],
          platforms: [...(draft.platforms ?? platforms)],
          status: draft.status ?? 'candidate',
          ...(opportunityScore === undefined ? {} : { score: opportunityScore }),
          ...(draft.confidence === undefined ? {} : { confidence: draft.confidence }),
        });

        const explicitScores = Array.isArray(draft.scores) ? draft.scores.filter(isScoreDraft) : [];
        const scores: readonly PersistOpportunityScoreDraft[] =
          explicitScores.length > 0
            ? explicitScores.map((score) => ({ ...score, score: clampScore(score.score) }))
            : opportunityScore === undefined
              ? []
              : [
                  {
                    dimension: DEMAND_DIMENSION,
                    score: opportunityScore,
                    ...(draft.confidence === undefined ? {} : { confidence: draft.confidence }),
                    evidenceIds,
                  },
                ];
        for (const score of scores) {
          repository.saveScore({
            id: newId(),
            opportunityId: draft.id,
            dimension: score.dimension,
            score: score.score,
            ...(score.weight === undefined ? {} : { weight: score.weight }),
            ...(score.confidence === undefined ? {} : { confidence: score.confidence }),
            ...(score.explanation === undefined ? {} : { explanation: score.explanation }),
            evidenceIds: [...(score.evidenceIds ?? [])],
          });
        }

        const explicitEvidence = Array.isArray(draft.evidence)
          ? draft.evidence.filter(isEvidenceDraft)
          : [];
        const evidence: readonly PersistOpportunityEvidenceDraft[] =
          explicitEvidence.length > 0
            ? explicitEvidence
            : evidenceIds.map((evidenceId) => ({
                evidenceId,
                dimension: DEMAND_DIMENSION,
              }));
        for (const link of evidence) {
          repository.addEvidence({
            opportunityId: draft.id,
            evidenceId: link.evidenceId,
            dimension: link.dimension,
            ...(link.weight === undefined ? {} : { weight: link.weight }),
          });
        }
      }
    },
  };
}
