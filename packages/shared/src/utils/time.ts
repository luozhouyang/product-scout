/** Current time as an ISO 8601 UTC string, the repo-wide timestamp format. */
export function nowIso(): string {
  return new Date().toISOString();
}
