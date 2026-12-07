/**
 * Fixed clock shared by tests and fixtures.
 *
 * Keeping every timestamp derived from one instant keeps database and
 * snapshot assertions deterministic across machines and time zones.
 */
export const FIXED_NOW = '2026-12-07T12:00:00.000Z';

/** Calendar day of {@link FIXED_NOW}. */
export const FIXED_DAY = '2026-12-07';

const FIXED_NOW_MS = Date.parse(FIXED_NOW);
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** An ISO timestamp offset from {@link FIXED_NOW} by a number of milliseconds. */
export function fixedTime(offsetMs = 0): string {
  return new Date(FIXED_NOW_MS + offsetMs).toISOString();
}

export function fixedMinutesAgo(minutes: number): string {
  return fixedTime(-minutes * MINUTE_MS);
}

export function fixedHoursAgo(hours: number): string {
  return fixedTime(-hours * HOUR_MS);
}

export function fixedDaysAgo(days: number): string {
  return fixedTime(-days * DAY_MS);
}

export function fixedDaysFromNow(days: number): string {
  return fixedTime(days * DAY_MS);
}

/** Common fixture timestamps, precomputed once for readable assertions. */
export const FIXED_TIMES = {
  now: FIXED_NOW,
  oneMinuteAgo: fixedMinutesAgo(1),
  oneHourAgo: fixedHoursAgo(1),
  oneDayAgo: fixedDaysAgo(1),
  oneWeekAgo: fixedDaysAgo(7),
  oneDayFromNow: fixedDaysFromNow(1),
} as const;
