import { and, desc, eq, inArray } from 'drizzle-orm';

import type { Evidence, JsonObject } from '@product-intelligence/contracts';

import type { DatabaseClient } from '../client.ts';
import { evidence } from '../schema/index.ts';
import { parseJson, stringifyJson } from './json.ts';

export interface EvidenceInput {
  id: string;
  sourceType: Evidence['sourceType'];
  sourceId?: string | undefined;
  sourceUrl?: string | undefined;
  observedAt?: string | undefined;
  collectedAt: string;
  fieldPath?: string | undefined;
  rawValue?: string | undefined;
  normalizedValue?: string | undefined;
  methodology?: string | undefined;
  confidence?: number | undefined;
  metadata?: JsonObject | undefined;
}

type EvidenceRow = typeof evidence.$inferSelect;

export class EvidenceRepository {
  constructor(private readonly db: DatabaseClient) {}

  insert(input: EvidenceInput): Evidence {
    const row = this.db
      .insert(evidence)
      .values({
        id: input.id,
        sourceType: input.sourceType,
        sourceId: input.sourceId ?? null,
        sourceUrl: input.sourceUrl ?? null,
        observedAt: input.observedAt ?? null,
        collectedAt: input.collectedAt,
        fieldPath: input.fieldPath ?? null,
        rawValue: input.rawValue ?? null,
        normalizedValue: input.normalizedValue ?? null,
        methodology: input.methodology ?? null,
        confidence: input.confidence ?? null,
        metadataJson: stringifyJson(input.metadata ?? {}),
      })
      .returning()
      .get();

    return toEvidence(row);
  }

  insertMany(inputs: EvidenceInput[]): Evidence[] {
    if (inputs.length === 0) {
      return [];
    }

    return this.db.transaction((tx) =>
      tx
        .insert(evidence)
        .values(
          inputs.map((input) => ({
            id: input.id,
            sourceType: input.sourceType,
            sourceId: input.sourceId ?? null,
            sourceUrl: input.sourceUrl ?? null,
            observedAt: input.observedAt ?? null,
            collectedAt: input.collectedAt,
            fieldPath: input.fieldPath ?? null,
            rawValue: input.rawValue ?? null,
            normalizedValue: input.normalizedValue ?? null,
            methodology: input.methodology ?? null,
            confidence: input.confidence ?? null,
            metadataJson: stringifyJson(input.metadata ?? {}),
          })),
        )
        .onConflictDoNothing()
        .returning()
        .all()
        .map(toEvidence),
    );
  }

  findById(id: string): Evidence | undefined {
    const row = this.db.select().from(evidence).where(eq(evidence.id, id)).get();
    return row ? toEvidence(row) : undefined;
  }

  findByIds(ids: string[]): Evidence[] {
    if (ids.length === 0) {
      return [];
    }
    return this.db.select().from(evidence).where(inArray(evidence.id, ids)).all().map(toEvidence);
  }

  listBySource(sourceType: string, sourceId: string): Evidence[] {
    return this.db
      .select()
      .from(evidence)
      .where(and(eq(evidence.sourceType, sourceType), eq(evidence.sourceId, sourceId)))
      .orderBy(desc(evidence.collectedAt))
      .all()
      .map(toEvidence);
  }
}

function toEvidence(row: EvidenceRow): Evidence {
  return {
    id: row.id,
    sourceType: row.sourceType as Evidence['sourceType'],
    sourceId: row.sourceId ?? undefined,
    sourceUrl: row.sourceUrl ?? undefined,
    observedAt: row.observedAt ?? undefined,
    collectedAt: row.collectedAt,
    fieldPath: row.fieldPath ?? undefined,
    rawValue: row.rawValue ?? undefined,
    normalizedValue: row.normalizedValue ?? undefined,
    methodology: row.methodology ?? undefined,
    confidence: row.confidence ?? undefined,
    metadata: parseJson<JsonObject>(row.metadataJson, {}),
  };
}
