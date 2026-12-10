import type { PersistOpportunityDraft } from '@product-scout/core';
import { newId } from '@product-scout/shared';
import { z } from 'zod';

import type { McpServices } from '../services.ts';
import { defineTool, type McpToolDefinition } from '../tool-registry.ts';
import {
  clampLimit,
  listingEvidenceIds,
  recordArtifact,
  resultSchema,
  unsupported,
  uniqueStrings,
} from './helpers.ts';

const evidenceReferenceSchema = z.object({
  evidenceId: z.string().min(1),
  fieldPath: z.string().optional(),
  confidence: z.number().optional(),
});

export function trendTools(services: McpServices): McpToolDefinition[] {
  return [
    defineTool({
      name: 'search_trend_keywords',
      description:
        'Search external keyword-trend sources for a seed term. No keyword-trend provider is wired.',
      mutates: false,
      input: z.object({
        query: z.string().min(1),
        market: z.string().optional(),
        limit: z.number().int().positive().max(100).optional(),
        researchId: z.string().min(1).optional(),
      }),
      output: resultSchema({}),
      handler: async (input) => {
        const output = unsupported([
          'keyword trend provider is not wired',
          'no keyword search-volume series was read or synthesized',
        ]);
        await recordArtifact(
          services,
          input.researchId,
          'trend',
          {
            query: input.query,
            ...(input.market === undefined ? {} : { market: input.market }),
          },
          output,
        );
        return output;
      },
    }),

    defineTool({
      name: 'get_keyword_trends',
      description:
        'Load historical search-interest points for a keyword. No keyword-trend observation store is wired.',
      mutates: false,
      input: z.object({
        keyword: z.string().min(1),
        market: z.string().optional(),
        from: z.string().optional(),
        to: z.string().optional(),
        researchId: z.string().min(1).optional(),
      }),
      output: resultSchema({}),
      handler: async (input) => {
        const output = unsupported([
          'keyword trend observation store is not exposed as an MCP application service',
          'no trend points were read or synthesized',
        ]);
        await recordArtifact(
          services,
          input.researchId,
          'trend',
          {
            keyword: input.keyword,
            ...(input.market === undefined ? {} : { market: input.market }),
            ...(input.from === undefined ? {} : { from: input.from }),
            ...(input.to === undefined ? {} : { to: input.to }),
          },
          output,
        );
        return output;
      },
    }),

    defineTool({
      name: 'analyze_seasonality',
      description:
        'Compute a monthly seasonality index from at least twelve months of keyword observations. No trend observation source is wired.',
      mutates: false,
      input: z.object({
        keyword: z.string().min(1),
        market: z.string().optional(),
        from: z.string().optional(),
        to: z.string().optional(),
        researchId: z.string().min(1).optional(),
      }),
      output: resultSchema({}),
      handler: async (input) => {
        const output = unsupported([
          'seasonality needs a keyword observation series, but no trend service is wired',
          'no seasonal index was computed',
        ]);
        await recordArtifact(
          services,
          input.researchId,
          'trend',
          {
            keyword: input.keyword,
            ...(input.market === undefined ? {} : { market: input.market }),
            ...(input.from === undefined ? {} : { from: input.from }),
            ...(input.to === undefined ? {} : { to: input.to }),
          },
          output,
        );
        return output;
      },
    }),

    defineTool({
      name: 'discover_emerging_niches',
      description:
        'Cluster persisted listings by title similarity and surface candidate niches with their observed listing evidence. Trend direction stays unknown without keyword series.',
      mutates: false,
      input: z.object({
        query: z.string().min(1),
        limit: z.number().int().positive().max(200).optional(),
        minClusterSize: z.number().int().min(2).max(20).optional(),
        researchId: z.string().min(1).optional(),
      }),
      output: resultSchema({
        niches: z.array(
          z.object({
            nicheId: z.string().min(1),
            nicheName: z.string(),
            keywords: z.array(z.string()),
            relatedProducts: z.array(z.string()),
            trendDirection: z.enum(['rising', 'stable', 'declining', 'unknown']),
            opportunityHypothesis: z.string(),
            confidence: z.number(),
            demandSignals: z.array(evidenceReferenceSchema),
          }),
        ),
        opportunityIds: z.array(z.string().min(1)).optional(),
      }),
      handler: async (input) => {
        const limit = clampLimit(input.limit, 100, 200);
        const listings = services.listings.search(input.query, limit);
        if (listings.length === 0) {
          return {
            status: 'not_found' as const,
            warnings: [`no persisted listings matched "${input.query}"`],
            evidenceIds: [],
            niches: [],
          };
        }
        const discoveryInput = {
          listings: listings.map((listing) => {
            const evidenceId = services.observations.latestForListing(listing.id)?.evidenceId;
            return {
              id: listing.id,
              title: listing.title,
              ...(evidenceId === undefined ? {} : { evidenceId }),
            };
          }),
          ...(input.minClusterSize === undefined
            ? {}
            : { options: { minClusterSize: input.minClusterSize } }),
        };
        const results = services.intelligence.discoverProductOpportunities(discoveryInput);
        const warnings: string[] = [
          'trend direction is unknown because no keyword trend observations are wired',
        ];
        const niches = results.map((result) => ({
          nicheId: result.nicheId,
          nicheName: result.nicheName,
          keywords: [...result.keywords],
          relatedProducts: [...result.relatedProducts],
          trendDirection: result.trendDirection,
          opportunityHypothesis: result.opportunityHypothesis,
          confidence: result.confidence,
          demandSignals: result.demandSignals.map((signal) => ({
            evidenceId: signal.evidenceId,
            ...(signal.fieldPath === undefined ? {} : { fieldPath: signal.fieldPath }),
            ...(signal.confidence === undefined ? {} : { confidence: signal.confidence }),
          })),
        }));
        const evidenceIds = uniqueStrings([
          ...niches.flatMap((niche) => niche.demandSignals.map((signal) => signal.evidenceId)),
          ...listings.flatMap((listing) => listingEvidenceIds(services, listing.id)),
        ]);
        if (evidenceIds.length === 0) {
          warnings.push('cluster results have no observation evidence');
        }
        const output = {
          status: niches.length > 0 ? ('ok' as const) : ('not_found' as const),
          warnings,
          evidenceIds,
          niches,
        };
        await recordArtifact(
          services,
          input.researchId,
          'trend',
          {
            query: input.query,
            ...(input.minClusterSize === undefined ? {} : { minClusterSize: input.minClusterSize }),
          },
          output,
        );
        if (input.researchId === undefined) {
          return output;
        }
        const drafts: PersistOpportunityDraft[] = niches.map((niche) => ({
          id: newId(),
          nicheId: niche.nicheId,
          name: niche.nicheName,
          description: niche.opportunityHypothesis,
          status: 'candidate',
          score: niche.confidence,
          scores: [
            {
              dimension: 'market',
              score: niche.confidence,
              confidence: niche.confidence,
              evidenceIds: niche.demandSignals.map((signal) => signal.evidenceId),
            },
          ],
          evidence: niche.demandSignals.map((signal) => ({
            evidenceId: signal.evidenceId,
            dimension: 'market',
          })),
        }));
        if (drafts.length > 0) {
          services.runs.persistOpportunities(input.researchId, drafts, evidenceIds);
        }
        return { ...output, opportunityIds: drafts.map((draft) => draft.id) };
      },
    }),
  ];
}
