import { z } from 'zod';

import { IsoDateSchema, NonNegativeNumberSchema, UrlSchema } from '../schemas/primitives.ts';

export const UpdateProgressSchema = z.object({
  percent: z.number().min(0).max(100),
  transferred: NonNegativeNumberSchema,
  total: NonNegativeNumberSchema,
  bytesPerSecond: NonNegativeNumberSchema,
});

export type UpdateProgress = z.infer<typeof UpdateProgressSchema>;

export const UpdateErrorSchema = z.object({
  kind: z.enum(['network', 'integrity', 'install', 'unknown']),
  code: z.string().min(1),
  message: z.string().min(1),
  retryable: z.boolean(),
});

export type UpdateError = z.infer<typeof UpdateErrorSchema>;

export const UpdateStateSchema = z.enum([
  'disabled',
  'idle',
  'checking',
  'up-to-date',
  'available',
  'downloading',
  'downloaded',
  'error',
]);

export type UpdateState = z.infer<typeof UpdateStateSchema>;

export const UpdateStatusSchema = z.object({
  state: UpdateStateSchema,
  currentVersion: z.string().min(1),
  availableVersion: z.string().min(1).optional(),
  releaseUrl: UrlSchema.optional(),
  /** Plain text: tags stripped and truncated to 4000 characters by the main process. */
  releaseNotes: z.string().max(4000).optional(),
  progress: UpdateProgressSchema.optional(),
  checkedAt: IsoDateSchema.optional(),
  error: UpdateErrorSchema.optional(),
  installable: z.boolean(),
  channel: z.literal('stable'),
  disabledReason: z.enum(['development', 'unsupported-platform', 'env']).optional(),
});

export type UpdateStatus = z.infer<typeof UpdateStatusSchema>;
