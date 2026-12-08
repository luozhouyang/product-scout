import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { AppError } from '@product-intelligence/shared';

export interface ChannelState {
  version: 1;
  legacyCleanupVersion: number;
  extensionId?: string;
  extensionVersion?: string;
  token?: string;
  pairedAt?: string;
  lastSeenAt?: string;
}

export const DEFAULT_CHANNEL_STATE: ChannelState = {
  version: 1,
  legacyCleanupVersion: 0,
};

function isChannelState(value: unknown): value is ChannelState {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record['version'] === 1 &&
    typeof record['legacyCleanupVersion'] === 'number' &&
    (record['extensionId'] === undefined || typeof record['extensionId'] === 'string') &&
    (record['extensionVersion'] === undefined || typeof record['extensionVersion'] === 'string') &&
    (record['token'] === undefined || typeof record['token'] === 'string')
  );
}

/** Persists local channel pairing state as a 0600 JSON file in a 0700 directory. */
export class ChannelStateStore {
  constructor(private readonly filePath: string) {}

  async read(): Promise<ChannelState> {
    let raw: string;
    try {
      raw = await readFile(this.filePath, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return { ...DEFAULT_CHANNEL_STATE };
      }
      throw new AppError('INVALID_DATA', `Unable to read channel state at ${this.filePath}`, {
        cause: error,
      });
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch (error) {
      throw new AppError('INVALID_DATA', `Channel state at ${this.filePath} is not JSON`, {
        cause: error,
      });
    }
    if (!isChannelState(parsed)) {
      throw new AppError('INVALID_DATA', `Channel state at ${this.filePath} is invalid`);
    }
    return parsed;
  }

  async write(state: ChannelState): Promise<void> {
    const directory = path.dirname(this.filePath);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await chmod(directory, 0o700);
    await writeFile(this.filePath, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
    await chmod(this.filePath, 0o600);
  }

  async update(patch: Partial<ChannelState>): Promise<ChannelState> {
    const next = { ...(await this.read()), ...patch, version: 1 as const };
    await this.write(next);
    return next;
  }
}
