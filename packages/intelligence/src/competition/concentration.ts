/**
 * Market concentration (architecture §11.4).
 *
 * The Herfindahl-Hirschman Index is reported on the familiar 0–10,000 scale:
 * `sum(share^2) * 10000`, where shares are fractions of an observable volume.
 *
 * In this product the only volume that is consistently observable is review
 * count, so callers must label any resulting metric as review concentration and
 * must not describe it as sales share.
 */

export interface HhiBreakdown {
  /** HHI on the 0–10,000 scale. */
  hhi: number;
  /** Shares after normalization; all zero when every input is zero. */
  shares: number[];
  /** Raw sum of the supplied shares. */
  total: number;
  /** Whether the raw shares were rescaled because they did not sum to 1. */
  normalized: boolean;
  warnings: string[];
}

/** Shares may drift this far from 1 from floating point arithmetic alone. */
const SHARE_SUM_TOLERANCE = 1e-9;

function assertValidShares(shares: readonly number[]): void {
  for (const share of shares) {
    if (!Number.isFinite(share)) {
      throw new RangeError('HHI shares must be finite numbers');
    }
    if (share < 0) {
      throw new RangeError('HHI shares must be non-negative');
    }
  }
}

/**
 * Computes HHI together with the normalization warnings that the plain
 * `computeHhi` signature cannot return.
 *
 * - Empty or all-zero shares yield 0 (there is no observable volume).
 * - Shares are rescaled to sum to 1 when the total differs from 1 beyond
 *   floating point tolerance; that rescaling is reported as a warning.
 * - Non-negative shares guarantee the result stays within 0–10,000.
 */
export function computeHhiBreakdown(shares: readonly number[]): HhiBreakdown {
  assertValidShares(shares);

  const total = shares.reduce((sum, share) => sum + share, 0);
  const warnings: string[] = [];

  if (shares.length === 0 || total === 0) {
    warnings.push('shares sum to 0; concentration is undefined and reported as 0');
    return {
      hhi: 0,
      shares: shares.map(() => 0),
      total,
      normalized: false,
      warnings,
    };
  }

  const normalized = Math.abs(total - 1) > SHARE_SUM_TOLERANCE;
  if (normalized) {
    warnings.push(`shares sum to ${total}; normalized to 1 before computing HHI`);
  }

  const normalizedShares = shares.map((share) => share / total);
  const hhi = normalizedShares.reduce((sum, share) => sum + share * share, 0) * 10000;

  return {
    hhi,
    shares: normalizedShares,
    total,
    normalized,
    warnings,
  };
}

/**
 * Herfindahl-Hirschman Index on the 0–10,000 scale.
 *
 * This thin wrapper silently rescales shares whose total is not 1 (review
 * counts, for example). Callers that need to know whether rescaling happened
 * must use `computeHhiBreakdown`, which returns that warning.
 *
 * @throws RangeError when a share is negative or not finite.
 */
export function computeHhi(shares: readonly number[]): number {
  return computeHhiBreakdown(shares).hhi;
}
