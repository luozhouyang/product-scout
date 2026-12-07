import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { PlatformAdapter } from '../adapters/base/adapter';
import { AdapterRegistry } from '../adapters/base/registry';
import { requiredSelectors } from './page-detector';
import { runExtraction } from './extraction-runtime';

const NOW = '2026-12-07T00:00:00.000Z';
const INITIAL_URL = window.location.href;

/** Empty Etsy-like adapter: a valid search page can legitimately render no cards. */
function emptyAdapter(): PlatformAdapter {
  return {
    platform: 'etsy',
    detectPage(url: string) {
      return { platform: 'etsy', url, pageType: 'search', detectedAt: NOW };
    },
    async extractSearchResults(document: Document) {
      return {
        data: [],
        sourceUrl: document.URL,
        extractedAt: NOW,
        completeness: 0,
        warnings: ['search: no result cards found'],
      };
    },
    async extractListingDetail(document: Document) {
      return {
        data: [],
        sourceUrl: document.URL,
        extractedAt: NOW,
        completeness: 0,
        warnings: [],
      };
    },
  };
}

function registry(): AdapterRegistry {
  const instance = new AdapterRegistry();
  instance.register(emptyAdapter());
  return instance;
}

describe('extraction runtime readiness', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/');
    document.body.innerHTML = '';
  });

  afterEach(() => {
    window.history.replaceState({}, '', INITIAL_URL);
    document.body.innerHTML = '';
  });

  it('treats a rendered empty search page as a successful empty extraction', async () => {
    document.body.innerHTML = '<main id="content"><div data-search-results></div></main>';

    const outcome = await runExtraction({
      registry: registry(),
      document,
      url: window.location.href,
    });

    expect(outcome).toMatchObject({
      ok: true,
      pageUrl: window.location.href,
      action: 'search',
      result: { data: [], warnings: ['search: no result cards found'] },
    });
  });

  it('uses container landmarks instead of requiring a result item', () => {
    expect(requiredSelectors('etsy', 'search')).toContain('[data-search-results]');
    expect(requiredSelectors('etsy', 'reviews')).toEqual(
      expect.arrayContaining(['[data-reviews-list]', '[data-empty-state]']),
    );
    expect(requiredSelectors('temu', 'search')).toEqual(expect.arrayContaining(['#main', 'main']));
  });

  it('rejects a mismatched request URL with a retryable typed failure', async () => {
    document.body.innerHTML = '<main id="content"></main>';

    const outcome = await runExtraction({
      registry: registry(),
      document,
      url: 'https://www.etsy.com/search?q=mug',
    });

    expect(outcome).toMatchObject({
      ok: false,
      errorCode: 'EXTRACTION_FAILED',
      retryable: true,
      pageUrl: window.location.href,
      result: { data: [], records: [], sourceUrl: window.location.href },
    });
    expect(outcome.ok ? '' : outcome.message).toContain('does not match the live document');
  });

  it('ignores tracking parameters when correlating the request URL', async () => {
    window.history.replaceState({}, '', '/?utm_source=newsletter');
    document.body.innerHTML = '<main id="content"><div data-search-results></div></main>';

    const outcome = await runExtraction({
      registry: registry(),
      document,
      url: `${window.location.origin}/`,
    });

    expect(outcome.ok).toBe(true);
  });

  it('keeps NOT_IMPLEMENTED code and its empty-result envelope', async () => {
    const outcome = await runExtraction({
      registry: registry(),
      document,
      action: 'seller_detail',
      url: window.location.href,
    });

    expect(outcome).toMatchObject({
      ok: false,
      errorCode: 'NOT_IMPLEMENTED',
      pageUrl: window.location.href,
      result: { data: [], records: [], completeness: 0 },
    });
  });
});
