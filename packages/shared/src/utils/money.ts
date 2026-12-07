import { CURRENCY_MINOR_UNIT_SCALE } from '../constants/app.ts';

/**
 * Converts a major-unit amount to integer minor units (cents) without floating
 * point drift. `Math.sign` nudges negative values in the same direction as the
 * epsilon correction so values just below a half cent round symmetrically.
 */
export function toMinorUnits(amount: number): number {
  return Math.round((amount + Math.sign(amount) * Number.EPSILON) * CURRENCY_MINOR_UNIT_SCALE);
}

export function fromMinorUnits(minor: number): number {
  return minor / CURRENCY_MINOR_UNIT_SCALE;
}

/** Rounds a major-unit amount to two decimals, half away from zero. */
export function roundCurrency(amount: number): number {
  return fromMinorUnits(toMinorUnits(amount));
}
