import { z } from 'zod';

import { IdSchema, IsoDateSchema } from '../schemas/primitives.ts';

export const NicheSchema = z.object({
  id: IdSchema,
  name: z.string().min(1),
  marketId: IdSchema.optional(),
  keywordIds: z.array(IdSchema),
  description: z.string().optional(),
  createdAt: IsoDateSchema,
});

export type Niche = z.infer<typeof NicheSchema>;

export const NicheKeywordSchema = z.object({
  nicheId: IdSchema,
  keywordId: IdSchema,
  weight: z.number().min(0).max(1),
});

export type NicheKeyword = z.infer<typeof NicheKeywordSchema>;
