import { describe, expect, it } from 'vitest';

import type { ConnectionStatus } from './channel-client';
import { shouldAutoReconnect } from './reconnect-policy';

describe('shouldAutoReconnect', () => {
  it.each<ConnectionStatus>(['disconnected', 'connecting', 'desktop-offline'])(
    'allows the periodic alarm to retry from %s',
    (status) => {
      expect(shouldAutoReconnect(status)).toBe(true);
    },
  );

  it.each<ConnectionStatus>(['unauthorized', 'pairing'])(
    'does not retry from %s so pairing is not re-requested',
    (status) => {
      expect(shouldAutoReconnect(status)).toBe(false);
    },
  );

  it('does not retry an established connection', () => {
    expect(shouldAutoReconnect('connected')).toBe(false);
  });
});
