import { z } from 'zod';

import {
  CurrencySchema,
  IdSchema,
  IsoDateSchema,
  NonNegativeNumberSchema,
} from '../schemas/primitives.ts';

export const CountryCodeSchema = z.string().length(2).toUpperCase();

export const MarketSchema = z.object({
  id: IdSchema,
  countryCode: CountryCodeSchema,
  name: z.string().min(1),
  currency: CurrencySchema,
  language: z.string().optional(),
});

export type Market = z.infer<typeof MarketSchema>;

export const KeywordSchema = z.object({
  id: IdSchema,
  term: z.string().min(1),
  normalizedTerm: z.string().min(1),
  marketId: IdSchema.optional(),
});

export type Keyword = z.infer<typeof KeywordSchema>;

export const KeywordObservationSchema = z.object({
  id: IdSchema,
  keywordId: IdSchema,
  observedAt: IsoDateSchema,
  searchVolume: z.number().int().nonnegative().optional(),
  trendIndex: NonNegativeNumberSchema.optional(),
  sourceId: IdSchema,
  evidenceId: IdSchema.optional(),
});

export type KeywordObservation = z.infer<typeof KeywordObservationSchema>;

export const TrendObservationSchema = z.object({
  id: IdSchema,
  keywordId: IdSchema,
  periodStart: IsoDateSchema,
  periodEnd: IsoDateSchema,
  value: NonNegativeNumberSchema,
  sourceId: IdSchema,
  evidenceId: IdSchema.optional(),
});

export type TrendObservation = z.infer<typeof TrendObservationSchema>;
