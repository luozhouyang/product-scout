import { z } from 'zod';

import { IdSchema, IsoDateSchema } from '../schemas/primitives.ts';

export const MessageEndpointSchema = z.enum(['desktop', 'extension']);

export type MessageEndpoint = z.infer<typeof MessageEndpointSchema>;

export const MessageEnvelopeSchema = z.object({
  id: IdSchema,
  version: z.literal('1'),
  type: z.string().min(1),
  timestamp: IsoDateSchema,
  source: MessageEndpointSchema,
  target: MessageEndpointSchema,
  correlationId: z.string().optional(),
  // Envelope payloads are always message objects; typing them as a record keeps
  // `parse` results indexable while the generic `MessageEnvelope<T>` narrows it.
  payload: z.record(z.string(), z.unknown()),
});

export type MessageEnvelope<T = unknown> = Omit<
  z.infer<typeof MessageEnvelopeSchema>,
  'payload'
> & { payload: T };
