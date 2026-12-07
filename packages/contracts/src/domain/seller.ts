import { z } from 'zod';

import { IdSchema, JsonObjectSchema, UrlSchema } from '../schemas/primitives.ts';

export const SellerSchema = z.object({
  id: IdSchema,
  platform: z.string().min(1),
  externalId: z.string().min(1),
  name: z.string().optional(),
  country: z.string().optional(),
  shopUrl: UrlSchema.optional(),
  metadata: JsonObjectSchema,
});

export type Seller = z.infer<typeof SellerSchema>;

/** Full seller payload returned by a platform adapter's seller extraction. */
export const SellerDetailSchema = SellerSchema.extend({
  listingCount: z.number().int().nonnegative().optional(),
  rating: z.number().min(0).max(5).optional(),
});

export type SellerDetail = z.infer<typeof SellerDetailSchema>;
