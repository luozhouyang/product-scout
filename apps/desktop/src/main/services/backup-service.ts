import {
  copyFile,
  cp,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { backupDatabase, type DatabaseHandle } from '@product-intelligence/database';

/**
 * Backup and restore (Spec §16.3).
 *
 * A backup is a directory bundle:
 *
 *   backup-<timestamp>/
 *     manifest.json
 *     main.sqlite      (consistent online SQLite backup)
 *     settings.json
 *     skills/
 *
 * Restore always takes a pre-restore backup first and refuses to run without
 * explicit user confirmation.
 */

const BACKUP_VERSION = 1;

export interface BackupManifest {
  version: number;
  createdAt: string;
  reason: string;
  databaseFile: string;
  hasSettings: boolean;
  skillsFiles: number;
}

export interface BackupResult {
  directory: string;
  manifest: BackupManifest;
}

export interface RestoreOptions {
  /** Must be `true`; the caller confirms in the UI. */
  confirm: boolean;
}

export interface RestoreResult {
  restoredFrom: string;
  preRestoreBackup: string;
  settingsRestored: boolean;
  skillsRestored: boolean;
}

export type BackupServiceErrorCode =
  | 'confirmation_required'
  | 'invalid_backup'
  | 'restore_unavailable'
  | 'io_error';

export class BackupServiceError extends Error {
  constructor(
    readonly code: BackupServiceErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'BackupServiceError';
  }
}

export interface BackupServiceOptions {
  /** Live database file; the online backup API reads through the handle. */
  databasePath: string;
  backupsDir: string;
  settingsPath?: string;
  skillsDir?: string;
  /** Current live handle. Replaced after a successful restore. */
  handle: DatabaseHandle;
  /** Re-opens the database after restore; required for `restore()`. */
  openDatabase?: (path: string) => DatabaseHandle;
  now?: () => Date;
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function countFiles(root: string): Promise<number> {
  try {
    const entries = await readdir(root, { recursive: true, withFileTypes: true });
    return entries.filter((entry) => entry.isFile()).length;
  } catch {
    return 0;
  }
}

function timestamp(date: Date): string {
  return date.toISOString().replace(/[:.]/g, '-');
}

export class BackupService {
  private readonly databasePath: string;
  private readonly backupsDir: string;
  private readonly settingsPath: string | undefined;
  private readonly skillsDir: string | undefined;
  private readonly openDatabase: ((path: string) => DatabaseHandle) | undefined;
  private readonly now: () => Date;
  private handle: DatabaseHandle;

  constructor(options: BackupServiceOptions) {
    this.databasePath = resolve(options.databasePath);
    this.backupsDir = resolve(options.backupsDir);
    this.settingsPath =
      options.settingsPath === undefined ? undefined : resolve(options.settingsPath);
    this.skillsDir = options.skillsDir === undefined ? undefined : resolve(options.skillsDir);
    this.openDatabase = options.openDatabase;
    this.now = options.now ?? (() => new Date());
    this.handle = options.handle;
  }

  /** Current database handle (changes after a restore). */
  get database(): DatabaseHandle {
    return this.handle;
  }

  async backup(reason = 'manual'): Promise<BackupResult> {
    const createdAt = this.now();
    const baseName = `backup-${timestamp(createdAt)}`;
    let directory = join(this.backupsDir, baseName);
    let suffix = 1;

    while (await exists(directory)) {
      suffix += 1;
      directory = join(this.backupsDir, `${baseName}-${suffix}`);
    }

    try {
      await mkdir(directory, { recursive: true });

      const databaseFile = 'main.sqlite';
      await backupDatabase(this.handle, join(directory, databaseFile));

      let hasSettings = false;
      if (this.settingsPath !== undefined && (await exists(this.settingsPath))) {
        await copyFile(this.settingsPath, join(directory, 'settings.json'));
        hasSettings = true;
      } else {
        // Keep the bundle shape stable even before the user saves settings.
        await writeFile(join(directory, 'settings.json'), '{}\n', 'utf8');
      }

      let skillsFiles = 0;
      if (this.skillsDir !== undefined && (await exists(this.skillsDir))) {
        await cp(this.skillsDir, join(directory, 'skills'), { recursive: true });
        skillsFiles = await countFiles(join(directory, 'skills'));
      }

      const manifest: BackupManifest = {
        version: BACKUP_VERSION,
        createdAt: createdAt.toISOString(),
        reason,
        databaseFile,
        hasSettings,
        skillsFiles,
      };

      await writeFile(
        join(directory, 'manifest.json'),
        `${JSON.stringify(manifest, null, 2)}\n`,
        'utf8',
      );

      return { directory, manifest };
    } catch (error) {
      if (error instanceof BackupServiceError) {
        throw error;
      }
      throw new BackupServiceError('io_error', `backup failed: ${(error as Error).message}`);
    }
  }

  async restore(directory: string, options: RestoreOptions): Promise<RestoreResult> {
    if (options.confirm !== true) {
      throw new BackupServiceError(
        'confirmation_required',
        'restore requires explicit user confirmation',
      );
    }

    const source = resolve(directory);
    const manifest = await this.readManifest(source);

    if (this.openDatabase === undefined) {
      throw new BackupServiceError(
        'restore_unavailable',
        'restore requires an openDatabase callback to reopen the database',
      );
    }

    const backupDatabasePath = join(source, manifest.databaseFile);
    if (!(await exists(backupDatabasePath))) {
      throw new BackupServiceError(
        'invalid_backup',
        `backup database missing: ${backupDatabasePath}`,
      );
    }

    // Never overwrite the live database without a fresh copy of it.
    const preRestore = await this.backup('pre-restore');

    let reopened: DatabaseHandle;
    const stagedDatabase = `${this.databasePath}.restore-staged`;
    try {
      this.handle.close();
      await mkdir(dirname(this.databasePath), { recursive: true });
      // Stage first so a failed copy never leaves the live path empty.
      await copyFile(backupDatabasePath, stagedDatabase);
      await rm(this.databasePath, { force: true });
      await rm(`${this.databasePath}-wal`, { force: true });
      await rm(`${this.databasePath}-shm`, { force: true });
      await rename(stagedDatabase, this.databasePath);
      reopened = this.openDatabase(this.databasePath);
    } catch (error) {
      await rm(stagedDatabase, { force: true });
      throw new BackupServiceError('io_error', `restore failed: ${(error as Error).message}`);
    }

    this.handle = reopened;

    let settingsRestored = false;
    const backupSettings = join(source, 'settings.json');
    if (manifest.hasSettings && this.settingsPath !== undefined && (await exists(backupSettings))) {
      await mkdir(dirname(this.settingsPath), { recursive: true });
      await copyFile(backupSettings, this.settingsPath);
      settingsRestored = true;
    }

    let skillsRestored = false;
    const backupSkills = join(source, 'skills');
    if (manifest.skillsFiles > 0 && this.skillsDir !== undefined && (await exists(backupSkills))) {
      await rm(this.skillsDir, { recursive: true, force: true });
      await mkdir(dirname(this.skillsDir), { recursive: true });
      await cp(backupSkills, this.skillsDir, { recursive: true });
      skillsRestored = true;
    }

    return {
      restoredFrom: source,
      preRestoreBackup: preRestore.directory,
      settingsRestored,
      skillsRestored,
    };
  }

  private async readManifest(directory: string): Promise<BackupManifest> {
    const manifestPath = join(directory, 'manifest.json');
    let parsed: unknown;

    try {
      parsed = JSON.parse(await readFile(manifestPath, 'utf8'));
    } catch (error) {
      throw new BackupServiceError(
        'invalid_backup',
        `cannot read backup manifest at ${manifestPath}: ${(error as Error).message}`,
      );
    }

    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      (parsed as { version?: unknown }).version !== BACKUP_VERSION ||
      typeof (parsed as { databaseFile?: unknown }).databaseFile !== 'string'
    ) {
      throw new BackupServiceError(
        'invalid_backup',
        `unsupported backup manifest: ${manifestPath}`,
      );
    }

    return parsed as BackupManifest;
  }
}
