import { describe, expect, it } from 'vitest';

import {
  QUICK_EXTRACT_MESSAGE,
  QUICK_TARGET_MESSAGE,
  QUICK_TOAST_MESSAGE,
  readQuickExtractMessage,
} from './messages.ts';

describe('quick add content messages', () => {
  it('defines stable message types', () => {
    expect([QUICK_TARGET_MESSAGE, QUICK_EXTRACT_MESSAGE, QUICK_TOAST_MESSAGE]).toEqual([
      'ps.quick-target',
      'ps.quick-extract',
      'ps.quick-toast',
    ]);
  });

  it('parses a valid extract request', () => {
    expect(
      readQuickExtractMessage({
        type: QUICK_EXTRACT_MESSAGE,
        targetUrl: 'https://www.etsy.com/listing/123',
        targetKind: 'card',
      }),
    ).toEqual({ targetUrl: 'https://www.etsy.com/listing/123', targetKind: 'card' });
  });

  it('rejects malformed requests', () => {
    expect(
      readQuickExtractMessage({ type: QUICK_EXTRACT_MESSAGE, targetKind: 'card' }),
    ).toBeUndefined();
    expect(
      readQuickExtractMessage({
        type: QUICK_EXTRACT_MESSAGE,
        targetUrl: 'javascript:alert(1)',
        targetKind: 'card',
      }),
    ).toBeUndefined();
  });
});
