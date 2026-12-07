import { randomBytes } from 'node:crypto';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { AppError } from '@product-intelligence/shared';

export const TOKEN_BYTES = 32;

/** Creates a 32-byte random token as lowercase hex (64 characters). */
export function createToken(): string {
  return randomBytes(TOKEN_BYTES).toString('hex');
}

/** Writes a token file with 0600 permissions inside a 0700 directory. */
export async function writeTokenFile(filePath: string, token = createToken()): Promise<string> {
  const directory = path.dirname(filePath);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await chmod(directory, 0o700);
  await writeFile(filePath, `${token}\n`, { mode: 0o600 });
  await chmod(filePath, 0o600);
  return token;
}

export async function readTokenFile(filePath: string): Promise<string> {
  let contents: string;
  try {
    contents = await readFile(filePath, 'utf8');
  } catch (error) {
    throw new AppError('INVALID_DATA', `Token file not found at ${filePath}`, {
      cause: error,
      context: { filePath },
    });
  }

  const token = contents.trim();
  if (token === '') {
    throw new AppError('INVALID_DATA', `Token file at ${filePath} is empty`, {
      context: { filePath },
    });
  }
  return token;
}

/** Reads the token file, creating it on first use. */
export async function ensureTokenFile(filePath: string): Promise<string> {
  try {
    return await readTokenFile(filePath);
  } catch (error) {
    const cause = error instanceof Error ? (error as { cause?: unknown }).cause : undefined;
    if ((cause as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') {
      return writeTokenFile(filePath);
    }
    throw error;
  }
}
