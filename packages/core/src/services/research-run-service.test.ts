import { describe, expect, it, vi } from 'vitest';

import type { ResearchArtifact } from '@product-scout/contracts';
import type { SaveResearchArtifactInput } from '@product-scout/database';

import { ResearchRunService } from './research-run-service.ts';

function createService() {
  const run = {
    id: 'r1',
    sessionId: 's1',
    objective: 'wall art',
    markets: [],
    platforms: ['etsy'],
    constraints: {},
    status: 'open' as const,
    createdAt: '2026-12-10T00:00:00.000Z',
  };
  const artifacts: ResearchArtifact[] = [];
  const repository = {
    create: vi.fn(() => run),
    findBySessionId: vi.fn(() => run),
    findById: vi.fn(() => run),
    updateStatus: vi.fn(() => run),
    updateObjective: vi.fn(() => run),
    appendNote: vi.fn((input: { researchId: string; kind: string; content: string }) => ({
      id: 'n1',
      ...input,
      evidenceIds: [],
      createdAt: run.createdAt,
    })),
    listNotes: vi.fn(() => []),
    saveArtifact: vi.fn((input: SaveResearchArtifactInput): ResearchArtifact => {
      const artifact: ResearchArtifact = {
        id: `a${artifacts.length + 1}`,
        researchId: input.researchId,
        kind: input.kind,
        scope: input.scope,
        output: input.output,
        evidenceIds: [...(input.evidenceIds ?? [])],
        unknowns: [...(input.unknowns ?? [])],
        inputHash: input.inputHash,
        status: 'fresh',
        computedAt: input.computedAt,
      };
      artifacts.push(artifact);
      return artifact;
    }),
    listArtifacts: vi.fn(() => artifacts),
    setArtifactStatus: vi.fn((id: string, status: ResearchArtifact['status']) => {
      const artifact = artifacts.find((entry) => entry.id === id);
      if (artifact === undefined) return undefined;
      artifact.status = status;
      return artifact;
    }),
    appendEvent: vi.fn((input: { researchId: string; tool: string; inputHash: string }) => ({
      id: 'e1',
      ...input,
      outcome: 'ok',
      durationMs: 0,
      evidenceIds: [],
      createdAt: run.createdAt,
    })),
    listEvents: vi.fn(() => []),
    linkTask: vi.fn(() => true),
    listTaskIds: vi.fn(() => []),
    saveReport: vi.fn(),
  };
  const writer = {
    write: vi.fn(async () => ({ reportId: 'rep1', filePath: '/reports/rep1.md' })),
  };
  const service = new ResearchRunService({
    runs: repository as never,
    listings: {
      list: () => [{ id: 'l1', platformId: 'etsy', price: 20, sellerId: 's1' }],
    } as never,
    observations: {
      listByListing: () => [
        { observedAt: '2026-12-01T00:00:00Z' },
        { observedAt: '2026-12-08T00:00:00Z' },
      ],
    } as never,
    reviews: { listByListing: () => [{}] } as never,
    writer,
    now: () => new Date('2026-12-10T00:00:00.000Z'),
    createId: () => 'a1',
  });
  return { service, repository, writer, run, artifacts };
}

function staleArtifact(): ResearchArtifact {
  return {
    id: 'a0',
    researchId: 'r1',
    kind: 'competition',
    scope: {},
    output: { ok: true },
    evidenceIds: [],
    unknowns: [],
    inputHash: 'h0',
    status: 'stale',
    computedAt: '2026-12-10T00:00:00.000Z',
  };
}

describe('ResearchRunService', () => {
  it('returns context with coverage and gaps', () => {
    const { service } = createService();
    const context = service.getContext('r1');
    expect(context.coverage.listings).toBe(1);
    expect(context.gaps).toEqual([]);
  });

  it('records artifacts only with a research id', () => {
    const { service, repository } = createService();
    service.recordArtifact({
      researchId: 'r1',
      kind: 'competition',
      scope: { query: 'wall art' },
      output: { ok: true },
      evidenceIds: ['ev-1'],
      unknowns: [],
    });
    expect(repository.saveArtifact).toHaveBeenCalledOnce();
  });

  it('marks previous artifacts of the same kind stale', () => {
    const { service, artifacts } = createService();
    artifacts.push({
      ...staleArtifact(),
      id: 'a-old',
      status: 'fresh',
    });
    service.recordArtifact({
      researchId: 'r1',
      kind: 'competition',
      scope: { query: 'wall art' },
      output: { ok: true },
      evidenceIds: ['ev-1'],
      unknowns: [],
    });
    expect(artifacts.find((artifact) => artifact.id === 'a-old')?.status).toBe('stale');
  });

  it('publishes an inconclusive report when data is stale', async () => {
    const { service, writer, artifacts } = createService();
    artifacts.push(staleArtifact());
    const result = await service.finalize('r1', { allowInconclusive: true });
    expect(result.status).toBe('inconclusive');
    expect(writer.write).toHaveBeenCalledOnce();
  });

  it('refuses a normal publish when the contract fails', async () => {
    const { service, artifacts } = createService();
    artifacts.push(staleArtifact());
    await expect(service.finalize('r1')).rejects.toMatchObject({ code: 'CONTRACT_REFUSED' });
  });
});
