import { z } from 'zod';

import { IdSchema, IsoDateSchema, UrlSchema } from '../schemas/primitives.ts';

export const CollectPlatformSchema = z.enum(['etsy', 'temu']);

export type CollectPlatform = z.infer<typeof CollectPlatformSchema>;

export const CollectActionSchema = z.enum(['search', 'listing_detail', 'seller_detail', 'reviews']);

export type CollectAction = z.infer<typeof CollectActionSchema>;

export const CollectTaskPayloadSchema = z.object({
  taskId: IdSchema,
  platform: CollectPlatformSchema,
  action: CollectActionSchema,
  query: z.string().optional(),
  url: UrlSchema,
  maxItems: z.number().int().positive().optional(),
  checkpoint: z.string().optional(),
});

export type CollectTaskPayload = z.infer<typeof CollectTaskPayloadSchema>;

export const CollectResultPayloadSchema = z.object({
  taskId: IdSchema,
  platform: z.string().min(1),
  pageUrl: UrlSchema,
  records: z.array(z.unknown()),
  extractedAt: IsoDateSchema,
  pageIndex: z.number().int().nonnegative().optional(),
  nextCheckpoint: z.string().optional(),
  warnings: z.array(z.string()),
  chunkIndex: z.number().int().nonnegative().optional(),
  totalChunks: z.number().int().positive().optional(),
});

export type CollectResultPayload = z.infer<typeof CollectResultPayloadSchema>;

export const CollectMessageTypeSchema = z.enum([
  'collect.task',
  'collect.result',
  'collect.pause',
  'collect.resume',
  'collect.cancel',
  'collect.quick',
  'collect.quick.ack',
]);

export type CollectMessageType = z.infer<typeof CollectMessageTypeSchema>;
