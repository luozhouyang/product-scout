import { describe, expect, it } from 'vitest';

import {
  CHANNEL_PORT,
  CHANNEL_PROTOCOL_VERSION,
  ChannelControlSchema,
  ChannelHealthSchema,
  ChannelHelloSchema,
} from './channel.ts';

describe('channel protocol', () => {
  it('exposes the fixed loopback port and protocol version', () => {
    expect(CHANNEL_PORT).toBe(47831);
    expect(CHANNEL_PROTOCOL_VERSION).toBe(1);
  });

  it('parses a hello with an optional token', () => {
    expect(
      ChannelHelloSchema.parse({
        type: 'channel.hello',
        protocolVersion: 1,
        extensionVersion: '0.1.0',
      }),
    ).toMatchObject({ type: 'channel.hello', protocolVersion: 1 });

    expect(
      ChannelHelloSchema.parse({
        type: 'channel.hello',
        protocolVersion: 1,
        extensionVersion: '0.1.0',
        token: 'a'.repeat(64),
      }),
    ).toMatchObject({ token: 'a'.repeat(64) });
  });

  it('rejects tokens that are not 64 lowercase hex characters', () => {
    expect(() =>
      ChannelHelloSchema.parse({
        type: 'channel.hello',
        protocolVersion: 1,
        extensionVersion: '0.1.0',
        token: 'not-a-token',
      }),
    ).toThrow();

    expect(() =>
      ChannelControlSchema.parse({
        type: 'channel.paired',
        protocolVersion: 1,
        token: 'A'.repeat(64),
      }),
    ).toThrow();
  });

  it('accepts the REVOKED error code', () => {
    expect(
      ChannelControlSchema.parse({
        type: 'channel.error',
        code: 'REVOKED',
        message: 'Authorization was revoked',
      }),
    ).toMatchObject({ type: 'channel.error', code: 'REVOKED' });
  });

  it('carries optional feature lists on ready and paired frames', () => {
    const ready = ChannelControlSchema.parse({
      type: 'channel.ready',
      protocolVersion: CHANNEL_PROTOCOL_VERSION,
      features: ['collect.quick'],
    });
    expect(ready).toMatchObject({ features: ['collect.quick'] });

    const paired = ChannelControlSchema.parse({
      type: 'channel.paired',
      protocolVersion: CHANNEL_PROTOCOL_VERSION,
      token: 'a'.repeat(64),
      features: ['collect.quick'],
    });
    expect(paired).toMatchObject({ features: ['collect.quick'] });

    // Frames from older desktops omit the field entirely and must still parse.
    expect(
      ChannelControlSchema.parse({
        type: 'channel.ready',
        protocolVersion: CHANNEL_PROTOCOL_VERSION,
      }),
    ).not.toHaveProperty('features');
  });

  it('validates the health payload', () => {
    expect(
      ChannelHealthSchema.parse({
        service: 'product-intelligence',
        protocolVersion: 1,
        appVersion: '0.1.0',
        auth: 'unpaired',
      }),
    ).toMatchObject({ auth: 'unpaired' });
  });
});
