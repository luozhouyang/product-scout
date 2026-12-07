import { z } from 'zod';

/** Non-empty identifier for entities, messages and tasks. */
export const IdSchema = z.string().min(1);

/** ISO-8601 timestamp with an explicit offset or `Z` suffix. */
export const IsoDateSchema = z.string().datetime({ offset: true });

/** ISO-4217 currency code, normalized to upper case. */
export const CurrencySchema = z.string().length(3).toUpperCase();

export const UrlSchema = z.string().url();

/** Normalized confidence/score in the inclusive 0–1 range. */
export const ConfidenceSchema = z.number().min(0).max(1);

/** Normalized score in the inclusive 0–100 range. */
export const ScoreSchema = z.number().min(0).max(100);

/** Monetary amount or other nonnegative quantity. */
export const NonNegativeNumberSchema = z.number().nonnegative();

/** Positive integer count (page size, quantity, item count). */
export const PositiveIntSchema = z.number().int().positive();

/** Nonnegative integer counter or index. */
export const NonNegativeIntSchema = z.number().int().nonnegative();

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export const JsonValueSchema: z.ZodType<JsonValue> = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
  z.array(z.lazy(() => JsonValueSchema)),
  z.record(
    z.string(),
    z.lazy(() => JsonValueSchema),
  ),
]);

export const JsonObjectSchema = z.record(z.string(), JsonValueSchema);

export type JsonObject = z.infer<typeof JsonObjectSchema>;
