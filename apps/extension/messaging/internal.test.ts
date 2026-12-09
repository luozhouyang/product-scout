import { describe, expect, it } from 'vitest';

import { INTERNAL_MESSAGE_TYPE, isInternalRequest } from './internal.ts';

describe('channel reconnect request', () => {
  it('accepts the renamed channel.reconnect action', () => {
    expect(isInternalRequest({ type: INTERNAL_MESSAGE_TYPE, action: 'channel.reconnect' })).toBe(
      true,
    );
    expect(isInternalRequest({ type: INTERNAL_MESSAGE_TYPE, action: 'legacy.reconnect' })).toBe(
      false,
    );
  });

  it('accepts the desktop.open action', () => {
    expect(isInternalRequest({ type: INTERNAL_MESSAGE_TYPE, action: 'desktop.open' })).toBe(true);
  });

  it('accepts the desktop.launch action', () => {
    expect(isInternalRequest({ type: INTERNAL_MESSAGE_TYPE, action: 'desktop.launch' })).toBe(true);
  });
});
