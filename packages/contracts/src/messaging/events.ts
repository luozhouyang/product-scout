import { z } from 'zod';

import { IdSchema } from '../schemas/primitives.ts';

export const CollectionEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('task.accepted'),
    taskId: IdSchema,
  }),
  z.object({
    type: z.literal('task.progress'),
    taskId: IdSchema,
    progress: z.number().min(0).max(1),
  }),
  z.object({
    type: z.literal('task.result'),
    taskId: IdSchema,
    resultId: IdSchema,
  }),
  z.object({
    type: z.literal('task.completed'),
    taskId: IdSchema,
  }),
  z.object({
    type: z.literal('task.failed'),
    taskId: IdSchema,
    error: z.string().min(1),
    /** Stable extension error classification (e.g. RATE_LIMITED, FORBIDDEN). */
    errorCode: z.string().min(1).optional(),
  }),
]);

export type CollectionEvent = z.infer<typeof CollectionEventSchema>;

export const CollectionEventTypeSchema = z.enum([
  'task.accepted',
  'task.progress',
  'task.result',
  'task.completed',
  'task.failed',
]);

export type CollectionEventType = z.infer<typeof CollectionEventTypeSchema>;
