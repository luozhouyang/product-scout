import type { ResearchRunServicePort } from '@product-scout/core';

/**
 * A run-service facade bound to one agent session.
 *
 * The agent never passes a session id to a tool, so the composition root wraps
 * the run service per chat session and injects it there. Every create is
 * stamped with that session, which is what makes `research.getSummary` (and
 * the run rail) find the run the agent just opened.
 *
 * Delegates are written explicitly: spreading a class instance would copy
 * methods bound to the original instance and silently drop prototype state.
 */
export interface ScopedResearchRuns extends ResearchRunServicePort {
  /** The agent session every run created through this facade belongs to. */
  readonly sessionId: string;
}

export function scopeRuns(runs: ResearchRunServicePort, sessionId: string): ScopedResearchRuns {
  return {
    sessionId,
    // Idempotent: a second `start_research` in the same session must reuse the
    // run instead of tripping the service's one-run-per-session guard.
    create: (input) => {
      const existing = runs.getBySession(sessionId);
      if (existing !== undefined) {
        return existing;
      }
      return runs.create({ ...input, sessionId });
    },
    getBySession: (id) => runs.getBySession(id),
    getContext: (researchId) => runs.getContext(researchId),
    updateObjective: (researchId, objective) => runs.updateObjective(researchId, objective),
    note: (researchId, kind, content, evidenceIds) =>
      runs.note(researchId, kind, content, evidenceIds),
    recordArtifact: (input) => runs.recordArtifact(input),
    review: (researchId) => runs.review(researchId),
    finalize: (researchId, options) => runs.finalize(researchId, options),
    persistOpportunities: (researchId, opportunities, evidenceIds) =>
      runs.persistOpportunities(researchId, opportunities, evidenceIds),
    linkTask: (researchId, taskId) => runs.linkTask(researchId, taskId),
    listTaskIds: (researchId) => runs.listTaskIds(researchId),
    saveReport: (input) => runs.saveReport(input),
    recordEvent: (input) => runs.recordEvent(input),
  };
}
