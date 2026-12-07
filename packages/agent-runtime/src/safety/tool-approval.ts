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
 * treats as `'not-applicable'`. Unset entries still fall through to a tool's
 * own `needsApproval` setting (the AI SDK's documented precedence).
 *
 * Wiring contract: this policy only has an effect when the caller (Task 11b's
 * desktop `AgentService`) passes the returned object to `createResearchAgent`
 * as `toolApproval`. Every mutating tool must be present in `definitions`;
 * the policy fails open, so a mutating tool missing from the map runs without
 * asking the user.
 */
export function createToolApprovalPolicy(
  definitions: ReadonlyMap<string, ToolPolicyEntry>,
): Record<string, 'user-approval' | undefined> {
  return Object.fromEntries(
    [...definitions.entries()].map(([name, definition]) => [
      name,
      definition.mutates ? 'user-approval' : undefined,
    ]),
  );
}
