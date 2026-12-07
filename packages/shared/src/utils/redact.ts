export const REDACTED = '[REDACTED]';

const SENSITIVE_KEY_PATTERN = /(api[-_]?key|token|authorization|cookie)/i;

function isPlainObject(value: object): boolean {
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function redact(value: unknown, ancestors: readonly object[]): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }

  if (!Array.isArray(value) && !isPlainObject(value)) {
    return value;
  }

  if (ancestors.includes(value)) {
    return '[Circular]';
  }

  const nextAncestors = [...ancestors, value];

  if (Array.isArray(value)) {
    return value.map((item) => redact(item, nextAncestors));
  }

  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    result[key] = SENSITIVE_KEY_PATTERN.test(key) ? REDACTED : redact(entry, nextAncestors);
  }

  return result;
}

/**
 * Returns a deep copy of `value` with keys that look like credentials
 * (API keys, tokens, authorization and cookie headers) replaced by
 * `[REDACTED]`. The input is never mutated.
 */
export function redactSecrets(value: unknown): unknown {
  return redact(value, []);
}
