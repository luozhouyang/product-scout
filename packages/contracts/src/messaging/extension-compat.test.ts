import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { EXTENSION_STORE_ID, RECOMMENDED_EXTENSION_VERSION } from './extension-compat.ts';

function deriveExtensionId(key: string): string {
  const digest = createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex').slice(0, 32);
  return digest.replace(/[0-9a-f]/g, (hex) => String.fromCharCode(97 + Number.parseInt(hex, 16)));
}

describe('extension store metadata', () => {
  it('derives the same id as the committed extension key', () => {
    const raw = readFileSync(
      new URL('../../../../apps/extension/extension-key.json', import.meta.url),
      'utf8',
    );
    const { key } = JSON.parse(raw) as { key: string };
    expect(deriveExtensionId(key)).toBe(EXTENSION_STORE_ID);
  });

  it('ships the recommended extension version', () => {
    const raw = readFileSync(
      new URL('../../../../apps/extension/package.json', import.meta.url),
      'utf8',
    );
    expect((JSON.parse(raw) as { version: string }).version).toBe(RECOMMENDED_EXTENSION_VERSION);
  });
});
