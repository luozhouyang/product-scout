import {
  QUICK_COLLECT_ENVELOPE_TYPE,
  QuickCollectPayloadSchema,
  validateQuickCollectConsistency,
  type MessageEnvelope,
  type QuickCollectAckPayload,
  type QuickCollectPayload,
} from '@product-scout/contracts';
import type { QuickCollectOutcome } from '@product-scout/core';

export interface QuickHandlerOptions {
  ingest(payload: QuickCollectPayload): Promise<QuickCollectOutcome>;
  sendAck(payload: QuickCollectAckPayload): void;
  now?: () => number;
  limit?: number;
  windowMs?: number;
}

/**
 * Validates and admits one Quick Add delivery.
 *
 * The handler is stateful: it keeps a sliding window of arrival timestamps so
 * the desktop can enforce a per-process quota (60/minute by default). Build it
 * once per container so the window survives across envelopes.
 */
export function createQuickHandler(options: QuickHandlerOptions) {
  const now = options.now ?? (() => Date.now());
  const limit = options.limit ?? 60;
  const windowMs = options.windowMs ?? 60_000;
  const arrivals: number[] = [];

  function readQuickId(payload: unknown): string | undefined {
    if (typeof payload !== 'object' || payload === null) return undefined;
    const value = (payload as Record<string, unknown>)['quickId'];
    return typeof value === 'string' && value.startsWith('quick:') ? value : undefined;
  }

  return {
    async handle(envelope: MessageEnvelope): Promise<void> {
      if (envelope.type !== QUICK_COLLECT_ENVELOPE_TYPE) return;

      const parsed = QuickCollectPayloadSchema.safeParse(envelope.payload);
      if (!parsed.success) {
        const quickId = readQuickId(envelope.payload);
        if (quickId !== undefined) {
          options.sendAck({
            quickId,
            status: 'rejected',
            retryable: false,
            errorCode: 'INVALID_DATA',
            message: parsed.error.message.slice(0, 500),
          });
        }
        return;
      }

      const consistency = validateQuickCollectConsistency(parsed.data);
      if (!consistency.ok) {
        options.sendAck({
          quickId: parsed.data.quickId,
          status: 'rejected',
          retryable: false,
          errorCode: 'INVALID_DATA',
          message: consistency.message,
        });
        return;
      }

      const timestamp = now();
      while (arrivals.length > 0 && arrivals[0]! <= timestamp - windowMs) {
        arrivals.shift();
      }
      if (arrivals.length >= limit) {
        options.sendAck({
          quickId: parsed.data.quickId,
          status: 'rejected',
          retryable: true,
          errorCode: 'RATE_LIMITED',
          message: 'Too many quick add requests',
        });
        return;
      }
      arrivals.push(timestamp);

      try {
        const outcome = await options.ingest(parsed.data);
        if (outcome.status === 'rejected') {
          options.sendAck({
            quickId: parsed.data.quickId,
            status: 'rejected',
            retryable: false,
            errorCode: 'INVALID_DATA',
            message: outcome.message,
          });
          return;
        }
        // `already_completed` is a successful replay: the rows already exist.
        options.sendAck({ quickId: parsed.data.quickId, status: 'accepted', retryable: false });
      } catch (error) {
        options.sendAck({
          quickId: parsed.data.quickId,
          status: 'rejected',
          retryable: true,
          errorCode: 'INTERNAL_ERROR',
          message: error instanceof Error ? error.message.slice(0, 500) : 'Quick add failed',
        });
      }
    },
  };
}
