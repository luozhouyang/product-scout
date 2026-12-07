import { z } from 'zod';

import {
  CurrencySchema,
  IdSchema,
  IsoDateSchema,
  JsonObjectSchema,
  NonNegativeNumberSchema,
  UrlSchema,
} from '../schemas/primitives.ts';

export const SupplierVerificationStatusSchema = z.enum(['unverified', 'verified', 'stale']);

export const SupplierSchema = z.object({
  id: IdSchema,
  name: z.string().min(1),
  platform: z.string().optional(),
  url: UrlSchema.optional(),
  country: z.string().optional(),
  contact: z.string().optional(),
  minimumOrderQuantity: z.number().int().positive().optional(),
  leadTimeDays: z.number().int().nonnegative().optional(),
  verificationStatus: SupplierVerificationStatusSchema,
  verifiedAt: IsoDateSchema.optional(),
  metadata: JsonObjectSchema,
});

export type Supplier = z.infer<typeof SupplierSchema>;

export const SupplierQuoteSchema = z.object({
  id: IdSchema,
  supplierId: IdSchema,
  productId: IdSchema.optional(),
  unitPrice: NonNegativeNumberSchema,
  currency: CurrencySchema,
  minimumOrderQuantity: z.number().int().positive(),
  leadTimeDays: z.number().int().nonnegative().optional(),
  sourceUrl: UrlSchema.optional(),
  verifiedAt: IsoDateSchema.optional(),
  evidenceId: IdSchema.optional(),
});

export type SupplierQuote = z.infer<typeof SupplierQuoteSchema>;

export const SourcingRecommendationSchema = z.object({
  supplierId: IdSchema,
  quoteId: IdSchema.optional(),
  rationale: z.string().min(1),
  score: z.number().min(0).max(100).optional(),
  evidenceIds: z.array(IdSchema),
});

export type SourcingRecommendation = z.infer<typeof SourcingRecommendationSchema>;

export const PricingStrategySchema = z.object({
  currency: CurrencySchema,
  targetPrice: NonNegativeNumberSchema,
  minimumPrice: NonNegativeNumberSchema.optional(),
  maximumPrice: NonNegativeNumberSchema.optional(),
  rationale: z.string().optional(),
  evidenceIds: z.array(IdSchema),
});

export type PricingStrategy = z.infer<typeof PricingStrategySchema>;

export const ListingStrategySchema = z.object({
  titleTemplate: z.string().optional(),
  keywords: z.array(z.string().min(1)),
  descriptionPoints: z.array(z.string().min(1)),
  imageGuidance: z.array(z.string().min(1)),
  evidenceIds: z.array(IdSchema),
});

export type ListingStrategy = z.infer<typeof ListingStrategySchema>;

export const MarketingStrategySchema = z.object({
  channels: z.array(z.string().min(1)),
  messaging: z.array(z.string().min(1)),
  launchPlan: z.array(z.string().min(1)),
  evidenceIds: z.array(IdSchema),
});

export type MarketingStrategy = z.infer<typeof MarketingStrategySchema>;

export const RiskSeveritySchema = z.enum(['low', 'medium', 'high']);

export type RiskSeverity = z.infer<typeof RiskSeveritySchema>;

export const RiskAssessmentSchema = z.object({
  category: z.string().min(1),
  description: z.string().min(1),
  severity: RiskSeveritySchema,
  mitigation: z.string().optional(),
  evidenceIds: z.array(IdSchema),
});

export type RiskAssessment = z.infer<typeof RiskAssessmentSchema>;

export const ActionItemStatusSchema = z.enum(['pending', 'in_progress', 'done']);

export type ActionItemStatus = z.infer<typeof ActionItemStatusSchema>;

export const ActionItemSchema = z.object({
  id: IdSchema,
  title: z.string().min(1),
  description: z.string().optional(),
  owner: z.string().optional(),
  dueDate: IsoDateSchema.optional(),
  status: ActionItemStatusSchema,
});

export type ActionItem = z.infer<typeof ActionItemSchema>;

export const ProductConceptSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  differentiation: z.string().min(1),
  evidenceIds: z.array(IdSchema).optional(),
});

export type ProductConcept = z.infer<typeof ProductConceptSchema>;

export const MarketEntryStrategySchema = z.object({
  opportunityId: IdSchema,
  targetMarkets: z.array(z.string().min(1)),
  productConcepts: z.array(ProductConceptSchema),
  differentiationStrategies: z.array(z.string().min(1)),
  sourcingRecommendations: z.array(SourcingRecommendationSchema),
  pricingStrategy: PricingStrategySchema,
  listingStrategy: ListingStrategySchema,
  marketingStrategy: MarketingStrategySchema,
  risks: z.array(RiskAssessmentSchema),
  actionPlan: z.array(ActionItemSchema),
  evidenceIds: z.array(IdSchema).optional(),
});

export type MarketEntryStrategy = z.infer<typeof MarketEntryStrategySchema>;
