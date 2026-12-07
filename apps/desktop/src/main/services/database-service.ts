import { mkdir, rm, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import type {
  DatabaseBackupInput,
  DatabaseBackupResult,
  DatabaseInfo,
} from '@product-intelligence/contracts';
import { backupDatabase, type DatabaseHandle } from '@product-intelligence/database';
import { AppError } from '@product-intelligence/shared';

/**
 * Local SQLite diagnostics and backups (Spec §16.1/§16.3).
 *
 * Every value comes from the live handle or the filesystem: the service never
 * reports a placeholder path, size or schema version. Opening the database and
 * running migrations remains the composition root's job; `resolveMigrationsFolder`
 * is the shared path rule so development and packaged builds cannot drift.
 */

export interface DatabaseServiceOptions {
  handle: DatabaseHandle;
  databasePath: string;
  /** Defaults to `<databasePath dir>/backups`. */
  backupsDir: string;
  now?: () => Date;
}

export interface ResolveMigrationsFolderOptions {
  isPackaged: boolean;
  /** Electron's `process.resourcesPath`; required when packaged. */
  resourcesPath?: string;
}

/**
 * Development keeps the database package's own default (beside its compiled
 * module). Packaged builds copy the same migrations to `<resources>/drizzle`
 * through electron-builder's `extraResources`.
 */
export function resolveMigrationsFolder(
  options: ResolveMigrationsFolderOptions,
): string | undefined {
  if (!options.isPackaged) {
    return undefined;
  }

  const resourcesPath =
    options.resourcesPath ?? (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  if (resourcesPath === undefined || resourcesPath.trim() === '') {
    throw new AppError(
      'INTERNAL_ERROR',
      'resourcesPath is required to resolve drizzle migrations in a packaged app',
    );
  }

  return join(resourcesPath, 'drizzle');
}

function timestamp(date: Date): string {
  return date.toISOString().replace(/[:.]/g, '-');
}

async function pathExists(filePath: string): Promise<boolean> {
  try {
    await stat(filePath);
    return true;
  } catch {
    return false;
  }
}

async function isDirectory(filePath: string): Promise<boolean> {
  try {
    return (await stat(filePath)).isDirectory();
  } catch {
    return false;
  }
}

export class DesktopDatabaseService {
  private readonly handle: DatabaseHandle;
  private readonly databasePath: string;
  private readonly backupsDir: string;
  private readonly now: () => Date;

  constructor(options: DatabaseServiceOptions) {
    this.handle = options.handle;
    this.databasePath = resolve(options.databasePath);
    this.backupsDir = resolve(options.backupsDir);
    this.now = options.now ?? (() => new Date());
  }

  async getInfo(): Promise<DatabaseInfo> {
    const sizeBytes = await this.databaseSize(this.databasePath);
    const journalMode = this.handle.sqlite.pragma('journal_mode', { simple: true });

    return {
      path: this.databasePath,
      sizeBytes,
      schemaVersion: this.schemaVersion(),
      walMode: String(journalMode).toLowerCase() === 'wal',
    };
  }

  async backup(input: DatabaseBackupInput = {}): Promise<DatabaseBackupResult> {
    const createdAt = this.now();
    const destination = await this.resolveBackupDestination(input.destinationPath, createdAt);

    if (this.isLiveDatabasePath(destination)) {
      throw new AppError(
        'INVALID_INPUT',
        'Refusing to back up the database over the live database',
        {
          context: { destination, databasePath: this.databasePath },
        },
      );
    }

    try {
      await mkdir(dirname(destination), { recursive: true });
      await backupDatabase(this.handle, destination);
      const sizeBytes = await this.databaseSize(destination);
      return {
        filePath: destination,
        sizeBytes,
        createdAt: createdAt.toISOString(),
      };
    } catch (error) {
      // A failed backup must not leave a partially written file behind.
      await rm(destination, { force: true }).catch(() => undefined);
      if (error instanceof AppError) {
        throw error;
      }
      throw new AppError('DATABASE_ERROR', `Database backup failed: ${(error as Error).message}`, {
        cause: error,
        context: { destination },
      });
    }
  }

  private schemaVersion(): string {
    try {
      const row = this.handle.sqlite
        .prepare(
          'SELECT created_at AS createdAt FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 1',
        )
        .get() as { createdAt?: number | string | null } | undefined;
      if (row?.createdAt !== undefined && row.createdAt !== null) {
        return String(row.createdAt);
      }
    } catch {
      // No migrations table: the database exists but has no applied schema.
    }
    return '0';
  }

  private async databaseSize(filePath: string): Promise<number> {
    try {
      const info = await stat(filePath);
      return info.isFile() ? info.size : 0;
    } catch {
      return 0;
    }
  }

  private async resolveBackupDestination(
    requested: string | undefined,
    createdAt: Date,
  ): Promise<string> {
    const baseName = `backup-${timestamp(createdAt)}.sqlite`;

    if (requested === undefined || requested.trim() === '') {
      return this.uniquePath(join(this.backupsDir, baseName));
    }

    const absolute = resolve(requested);
    if (await isDirectory(absolute)) {
      return this.uniquePath(join(absolute, baseName));
    }
    return absolute;
  }

  private async uniquePath(candidate: string): Promise<string> {
    if (!(await pathExists(candidate))) {
      return candidate;
    }

    const withoutExtension = candidate.endsWith('.sqlite')
      ? candidate.slice(0, -'.sqlite'.length)
      : candidate;
    for (let suffix = 2; suffix < 10_000; suffix += 1) {
      const next = `${withoutExtension}-${suffix}.sqlite`;
      if (!(await pathExists(next))) {
        return next;
      }
    }
    throw new AppError('DATABASE_ERROR', 'Could not find a free backup file name', {
      context: { candidate },
    });
  }

  private isLiveDatabasePath(candidate: string): boolean {
    return (
      candidate === this.databasePath ||
      candidate === `${this.databasePath}-wal` ||
      candidate === `${this.databasePath}-shm`
    );
  }
}

export function createDatabaseService(options: DatabaseServiceOptions): DesktopDatabaseService {
  return new DesktopDatabaseService(options);
}
