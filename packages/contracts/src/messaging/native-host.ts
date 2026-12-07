import { z } from 'zod';

import { IdSchema } from '../schemas/primitives.ts';

export const NativeHostConfigSchema = z.object({
  socketPath: z.string().min(1),
  token: z.string().min(1),
  protocolVersion: z.number().int().positive(),
});

export type NativeHostConfig = z.infer<typeof NativeHostConfigSchema>;

export const HostHelloSchema = z.object({
  type: z.literal('host.hello'),
  token: IdSchema,
  protocolVersion: z.number().int().positive(),
  extensionVersion: z.string().min(1),
});

export type HostHello = z.infer<typeof HostHelloSchema>;

export const HostHelloAckSchema = z.object({
  type: z.literal('host.hello.ack'),
  protocolVersion: z.number().int().positive(),
  ok: z.boolean(),
});

export type HostHelloAck = z.infer<typeof HostHelloAckSchema>;

export const NativeHostHandshakeSchema = z.discriminatedUnion('type', [
  HostHelloSchema,
  HostHelloAckSchema,
]);

export type NativeHostHandshake = z.infer<typeof NativeHostHandshakeSchema>;
