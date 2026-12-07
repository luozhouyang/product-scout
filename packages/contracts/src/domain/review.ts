import { z } from 'zod';

import { IdSchema, IsoDateSchema } from '../schemas/primitives.ts';

export const NormalizedReviewSchema = z.object({
  id: IdSchema,
  listingId: IdSchema,
  externalId: z.string().min(1),
  rating: z.number().min(0).max(5),
  content: z.string(),
  language: z.string().optional(),
  country: z.string().optional(),
  createdAt: IsoDateSchema,
  collectedAt: IsoDateSchema,
  evidenceId: IdSchema.optional(),
});

export type NormalizedReview = z.infer<typeof NormalizedReviewSchema>;
