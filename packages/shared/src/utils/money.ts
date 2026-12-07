import { CURRENCY_MINOR_UNIT_SCALE } from '../constants/app.ts';

/**
 * Converts a major-unit amount to integer minor units (cents) with symmetric
 * half-away-from-zero rounding. Rounding the magnitude first and reapplying the
 * sign avoids `Math.round`'s bias toward positive infinity for negative halves.
 */
export function toMinorUnits(amount: number): number {
  if (amount === 0) {
    return 0;
  }

  const magnitude = Math.round((Math.abs(amount) + Number.EPSILON) * CURRENCY_MINOR_UNIT_SCALE);

  return Math.sign(amount) * magnitude;
}

export function fromMinorUnits(minor: number): number {
  return minor / CURRENCY_MINOR_UNIT_SCALE;
}

/** Rounds a major-unit amount to two decimals, half away from zero. */
export function roundCurrency(amount: number): number {
  return fromMinorUnits(toMinorUnits(amount));
}
