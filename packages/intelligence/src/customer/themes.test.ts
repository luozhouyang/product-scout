import { describe, expect, it } from 'vitest';

import { extractReviewThemes } from './themes.ts';

describe('extractReviewThemes', () => {
  it('returns no themes for empty or stopword-only reviews', () => {
    expect(extractReviewThemes([])).toEqual([]);
    expect(
      extractReviewThemes([
        { id: 'r1', content: 'It is really very good and I love it.' },
        { id: 'r2', content: 'The item was just as expected.' },
      ]),
    ).toEqual([]);
  });

  it('drops themes whose reviews carry no evidence id', () => {
    expect(
      extractReviewThemes([
        { content: 'fabric pilling after washing' },
        { content: 'fabric pilling again' },
      ]),
    ).toEqual([]);
  });

  it('groups a recurring complaint into an evidence-backed negative theme', () => {
    const themes = extractReviewThemes(
      [
        {
          id: 'r1',
          evidenceId: 'e1',
          rating: 1,
          content: 'The material is thin material and it broke after one week.',
        },
        {
          id: 'r2',
          evidenceId: 'e2',
          rating: 2,
          content: 'Very thin material, ripped quickly.',
        },
        {
          id: 'r3',
          evidenceId: 'e3',
          rating: 5,
          content: 'Beautiful print and great colors.',
        },
      ],
      { minCount: 2 },
    );

    expect(themes).toContainEqual({
      theme: 'thin material',
      sentiment: 'negative',
      count: 2,
      evidenceIds: ['e1', 'e2'],
    });
  });

  it('respects the minimum frequency threshold', () => {
    const reviews = [
      { id: 'r1', evidenceId: 'e1', rating: 1, content: 'Thin material broke.' },
      { id: 'r2', evidenceId: 'e2', rating: 2, content: 'Thin material ripped.' },
      { id: 'r3', evidenceId: 'e3', rating: 5, content: 'Sturdy frame survived shipping.' },
    ];

    expect(extractReviewThemes(reviews, { minCount: 3 })).toEqual([]);
    expect(extractReviewThemes(reviews, { minCount: 2 }).map((theme) => theme.theme)).toContain(
      'thin material',
    );
  });

  it('derives sentiment from ratings', () => {
    const themes = extractReviewThemes(
      [
        { id: 'r1', evidenceId: 'e1', rating: 5, content: 'Perfect gift, the colors pop.' },
        { id: 'r2', evidenceId: 'e2', rating: 4, content: 'Perfect gift, the color is lovely.' },
      ],
      { minCount: 2 },
    );

    expect(themes).toContainEqual({
      theme: 'perfect gift',
      sentiment: 'positive',
      count: 2,
      evidenceIds: ['e1', 'e2'],
    });
  });

  it('merges singular and plural wording before counting', () => {
    const themes = extractReviewThemes(
      [
        { id: 'r1', evidenceId: 'e1', rating: 5, content: 'colors pop' },
        { id: 'r2', evidenceId: 'e2', rating: 5, content: 'color pop' },
      ],
      { minCount: 2 },
    );

    expect(themes).toContainEqual({
      theme: 'color pop',
      sentiment: 'positive',
      count: 2,
      evidenceIds: ['e1', 'e2'],
    });
  });

  it('marks a theme with both praise and complaints as mixed', () => {
    const themes = extractReviewThemes(
      [
        { id: 'r1', evidenceId: 'e1', rating: 1, content: 'Gift wrapping arrived torn.' },
        { id: 'r2', evidenceId: 'e2', rating: 5, content: 'Gift wrapping was lovely.' },
      ],
      { minCount: 2 },
    );

    expect(themes).toContainEqual({
      theme: 'gift wrapping',
      sentiment: 'mixed',
      count: 2,
      evidenceIds: ['e1', 'e2'],
    });
  });

  it('applies negation instead of turning a complaint into a positive theme', () => {
    const themes = extractReviewThemes(
      [
        { id: 'r1', evidenceId: 'e1', content: 'not great fabric quality' },
        { id: 'r2', evidenceId: 'e2', content: 'not great fabric quality at all' },
      ],
      { minCount: 2 },
    );

    expect(themes.find((theme) => theme.theme === 'fabric quality')?.sentiment).toBe('negative');
    expect(themes.some((theme) => theme.sentiment === 'positive')).toBe(false);
  });

  it('never builds a bigram by splicing out a negation', () => {
    const themes = extractReviewThemes(
      [
        { id: 'r1', evidenceId: 'e1', rating: 1, content: 'not worth the money' },
        { id: 'r2', evidenceId: 'e2', rating: 1, content: 'not worth the money at all' },
      ],
      { minCount: 2 },
    );

    expect(themes.map((theme) => theme.theme)).not.toContain('worth money');
    expect(themes.every((theme) => theme.sentiment === 'negative')).toBe(true);
  });

  it('falls back to review ids for evidence, including empty evidence ids', () => {
    const themes = extractReviewThemes(
      [
        { id: 'r1', evidenceId: '', rating: 1, content: 'fabric pilling after washing' },
        { id: 'r2', rating: 1, content: 'fabric pilling again' },
        { id: 'r3', rating: 5, content: 'beautiful packaging' },
        { id: 'r4', rating: 5, content: 'beautiful packaging again' },
        { id: 'r5', rating: 1, content: 'fabric pilling once more' },
      ],
      { minCount: 2, maxThemes: 1 },
    );

    expect(themes).toHaveLength(1);
    expect(themes[0]?.theme).toBe('fabric pilling');
    expect(themes[0]?.evidenceIds).toEqual(['r1', 'r2', 'r5']);
  });

  it('is deterministic', () => {
    const reviews = [
      { id: 'r1', evidenceId: 'e1', rating: 1, content: 'thin material broke quickly' },
      { id: 'r2', evidenceId: 'e2', rating: 2, content: 'thin material ripped quickly' },
    ];

    expect(extractReviewThemes(reviews, { minCount: 2 })).toEqual(
      extractReviewThemes(reviews, { minCount: 2 }),
    );
  });
});
