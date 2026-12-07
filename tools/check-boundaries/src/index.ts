import { allowedWorkspaceEdges } from './rules.ts';

export interface WorkspacePackage {
  name: string;
  dependencies?: Record<string, string>;
}

export interface BoundaryResult {
  ok: boolean;
  errors: string[];
}

/** Every workspace package lives under the same npm scope. */
const WORKSPACE_PREFIX = '@product-intelligence/';

/** Maps `@product-intelligence/foo` to the `foo` used by the rules table. */
export function shortPackageName(name: string): string {
  return name.startsWith(WORKSPACE_PREFIX) ? name.slice(WORKSPACE_PREFIX.length) : name;
}

function isWorkspaceDependency(specifier: string): boolean {
  return specifier.startsWith('workspace:');
}

/**
 * Checks every workspace edge against the allowed dependency graph.
 *
 * A package missing from the rules table is treated as having no allowed
 * workspace dependencies, so a new package cannot quietly bypass the rules.
 */
export function checkBoundaries(packages: WorkspacePackage[]): BoundaryResult {
  const errors: string[] = [];

  for (const pkg of packages) {
    const allowed = new Set(allowedWorkspaceEdges[pkg.name] ?? []);

    for (const [dependency, specifier] of Object.entries(pkg.dependencies ?? {})) {
      if (!isWorkspaceDependency(specifier)) {
        continue;
      }

      if (!allowed.has(shortPackageName(dependency))) {
        errors.push(
          `${shortPackageName(pkg.name)} -> ${shortPackageName(dependency)} is not an allowed workspace dependency`,
        );
      }
    }
  }

  return { ok: errors.length === 0, errors };
}
