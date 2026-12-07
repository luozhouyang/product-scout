export function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (value === null || value === undefined || value === '') {
    return fallback;
  }

  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function stringifyJson(value: unknown): string {
  return JSON.stringify(value ?? {});
}

export function optional<T>(value: T | null | undefined): T | undefined {
  return value ?? undefined;
}

export function nowIso(): string {
  return new Date().toISOString();
}
