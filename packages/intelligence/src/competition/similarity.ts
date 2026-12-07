/**
 * Product title similarity (architecture §11.4).
 *
 * Titles are reduced to lowercase alphanumeric tokens and compared with the
 * Jaccard index (`|A ∩ B| / |A ∪ B|`). The module score is the mean Jaccard
 * score across every unordered pair of titles.
 *
 * Titles without any tokens (empty or punctuation-only) contribute a similarity
 * of 0 against anything else; the empty set is not treated as "identical".
 *
 * Limitation: tokenization is whitespace/punctuation based. Titles in scripts
 * without word separators (e.g. Chinese) collapse to one token, so distinct
 * titles may score 0 and repeated review text may surface as a whole-phrase
 * theme. Similarity and theme detection must not be treated as meaningful for
 * unsegmented scripts until a segmenter is added.
 */

const TOKEN_SEPARATOR = /[^\p{L}\p{N}]+/u;

/** Lowercase alphanumeric tokens of a title. */
export function tokenizeTitle(title: string): string[] {
  return title
    .toLowerCase()
    .split(TOKEN_SEPARATOR)
    .filter((token) => token.length > 0);
}

export function jaccardSimilarity(left: ReadonlySet<string>, right: ReadonlySet<string>): number {
  if (left.size === 0 || right.size === 0) {
    return 0;
  }

  const [smaller, larger] = left.size <= right.size ? [left, right] : [right, left];
  let intersection = 0;
  for (const token of smaller) {
    if (larger.has(token)) {
      intersection += 1;
    }
  }

  const union = left.size + right.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Mean pairwise Jaccard similarity of product titles.
 *
 * Fewer than two titles means there is no pair to compare, so the score is 0
 * rather than an undefined value.
 */
export function productSimilarityScore(titles: readonly string[]): number {
  if (titles.length < 2) {
    return 0;
  }

  const tokenSets = titles.map((title) => new Set(tokenizeTitle(title)));
  let pairTotal = 0;
  let pairCount = 0;

  for (let left = 0; left < tokenSets.length; left += 1) {
    for (let right = left + 1; right < tokenSets.length; right += 1) {
      const leftSet = tokenSets[left];
      const rightSet = tokenSets[right];
      if (leftSet === undefined || rightSet === undefined) {
        continue;
      }
      pairTotal += jaccardSimilarity(leftSet, rightSet);
      pairCount += 1;
    }
  }

  return pairCount === 0 ? 0 : pairTotal / pairCount;
}
