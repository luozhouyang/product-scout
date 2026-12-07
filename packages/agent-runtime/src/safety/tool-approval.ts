import type { ToolApprovalStatus } from 'ai';

/** Capability summary for a single tool, used to derive its approval status. */
export interface ToolPolicyEntry {
  /** Whether the tool changes external state and therefore needs approval. */
  mutates: boolean;
}

/**
 * Builds a per-tool approval policy for the AI SDK tool loop.
 *
 * Tools that mutate state require explicit user approval
 * (`'user-approval'`); every other tool is left unset, which the AI SDK
 * treats as `'not-applicable'`.
 */
export function createToolApprovalPolicy(
  definitions: ReadonlyMap<string, ToolPolicyEntry>,
): Record<string, ToolApprovalStatus> {
  return Object.fromEntries(
    [...definitions.entries()].map(([name, definition]) => [
      name,
      definition.mutates ? 'user-approval' : undefined,
    ]),
  );
}
