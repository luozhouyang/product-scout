#!/usr/bin/env vpx
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  checkBoundaries,
  DEPENDENCY_FIELDS,
  WORKSPACE_PREFIX,
  type WorkspacePackage,
} from './index.ts';

/** Directories that never contain workspace packages worth checking. */
const IGNORED_DIRECTORIES = new Set([
  '.git',
  '.superpowers',
  '.vite',
  '.worktrees',
  'coverage',
  'dist',
  'dist-ssr',
  'docs',
  'node_modules',
  'out',
  'release',
]);

async function findPackageJsonFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (IGNORED_DIRECTORIES.has(entry.name)) {
        continue;
      }
      files.push(...(await findPackageJsonFiles(join(directory, entry.name))));
    } else if (entry.isFile() && entry.name === 'package.json') {
      files.push(join(directory, entry.name));
    }
  }

  return files;
}

function toWorkspacePackage(manifest: unknown): WorkspacePackage | null {
  if (typeof manifest !== 'object' || manifest === null) {
    return null;
  }

  const record = manifest as Record<string, unknown>;
  const name = record['name'];
  if (typeof name !== 'string' || !name.startsWith(WORKSPACE_PREFIX)) {
    return null;
  }

  const workspacePackage: WorkspacePackage = { name };

  for (const field of DEPENDENCY_FIELDS) {
    const rawDependencies = record[field];
    if (typeof rawDependencies !== 'object' || rawDependencies === null) {
      continue;
    }

    const dependencies: Record<string, string> = {};
    for (const [dependency, specifier] of Object.entries(rawDependencies)) {
      if (typeof specifier === 'string') {
        dependencies[dependency] = specifier;
      }
    }
    workspacePackage[field] = dependencies;
  }

  return workspacePackage;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function readManifest(file: string): Promise<unknown> {
  let contents: string;
  try {
    contents = await readFile(file, 'utf8');
  } catch (error) {
    throw new Error(`check-boundaries: failed to read ${file}: ${errorMessage(error)}`);
  }

  try {
    return JSON.parse(contents);
  } catch (error) {
    throw new Error(`check-boundaries: invalid JSON in ${file}: ${errorMessage(error)}`);
  }
}

async function readWorkspacePackages(root: string): Promise<WorkspacePackage[]> {
  const files = await findPackageJsonFiles(root);
  const packages: WorkspacePackage[] = [];

  for (const file of files) {
    const parsed = toWorkspacePackage(await readManifest(file));
    if (parsed) {
      packages.push(parsed);
    }
  }

  return packages.sort((a, b) => a.name.localeCompare(b.name));
}

const root = fileURLToPath(new URL('../../..', import.meta.url));
const packages = await readWorkspacePackages(root);
const result = checkBoundaries(packages);

if (result.ok) {
  console.log(`check-boundaries: ${packages.length} workspace packages OK`);
} else {
  for (const error of result.errors) {
    console.error(`check-boundaries: ${error}`);
  }
  process.exitCode = 1;
}
