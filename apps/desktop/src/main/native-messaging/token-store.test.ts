import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { createToken, ensureTokenFile, readTokenFile, writeTokenFile } from './token-store.ts';

const temporaryDirectories: string[] = [];

async function makeDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'pi-token-'));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('token store', () => {
  it('creates 32-byte random hex tokens', () => {
    const first = createToken();
    const second = createToken();
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(second).toMatch(/^[0-9a-f]{64}$/);
    expect(first).not.toBe(second);
  });

  it('writes 0600 token files in a 0700 directory and reads them back', async () => {
    const directory = await makeDirectory();
    const filePath = join(directory, 'secrets', 'token');
    const token = createToken();

    await expect(writeTokenFile(filePath, token)).resolves.toBe(token);

    expect((await stat(filePath)).mode & 0o777).toBe(0o600);
    expect((await stat(join(directory, 'secrets'))).mode & 0o777).toBe(0o700);
    await expect(readTokenFile(filePath)).resolves.toBe(token);
  });

  it('creates a token once and preserves it on later calls', async () => {
    const directory = await makeDirectory();
    const filePath = join(directory, 'token');

    const created = await ensureTokenFile(filePath);
    const existing = await ensureTokenFile(filePath);

    expect(existing).toBe(created);
    await expect(readTokenFile(filePath)).resolves.toBe(created);
  });

  it('reports a missing token file as INVALID_DATA', async () => {
    const directory = await makeDirectory();
    await expect(readTokenFile(join(directory, 'missing'))).rejects.toMatchObject({
      code: 'INVALID_DATA',
    });
  });
});
