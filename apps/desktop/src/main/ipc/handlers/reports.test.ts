import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Evidence, Opportunity, ResearchReport } from '@product-intelligence/contracts';
import { AppError } from '@product-intelligence/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  buildPersistedReportDocument,
  createReportsIpcHandlers,
  type ReportsIpcDependencies,
} from './reports.ts';

let directory: string;

const report: ResearchReport = {
  id: 'report-1',
  taskId: 'task-1',
  opportunityIds: ['opp-1'],
  format: 'markdown',
  filePath: '/old/report.md',
  generatedAt: '2026-12-01T00:00:00.000Z',
  evidenceIds: ['ev-1', 'ev-9'],
};

const opportunity: Opportunity = {
  id: 'opp-1',
  name: 'Travel organizer',
  description: 'Compression packing cube',
  targetMarkets: ['US'],
  platforms: ['amazon'],
  status: 'shortlisted',
  score: 82,
  confidence: 0.8,
  createdAt: '2026-12-01T00:00:00.000Z',
};

const evidence: Evidence = {
  id: 'ev-1',
  sourceType: 'marketplace',
  sourceUrl: 'https://example.com/listing',
  observedAt: '2026-12-01T00:00:00.000Z',
  collectedAt: '2026-12-01T00:00:00.000Z',
  fieldPath: 'price',
  normalizedValue: '29.99 USD',
  confidence: 0.9,
  metadata: {},
};

const history: ResearchReport[] = [
  report,
  {
    ...report,
    id: 'report-2',
    taskId: 'task-2',
    opportunityIds: ['opp-2'],
    format: 'pdf',
    filePath: '/old/report-2.pdf',
    generatedAt: '2026-12-02T00:00:00.000Z',
  },
  {
    ...report,
    id: 'report-3',
    taskId: 'task-1',
    opportunityIds: ['opp-1'],
    format: 'markdown',
    filePath: '/old/report-3.md',
    generatedAt: '2026-12-03T00:00:00.000Z',
  },
];

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'reports-ipc-'));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

function dependencies(overrides: Partial<ReportsIpcDependencies> = {}): ReportsIpcDependencies {
  return {
    research: {
      findReport: (id) => (id === report.id ? report : undefined),
      listReportRecords: () => history,
    },
    opportunities: { findById: (id) => (id === opportunity.id ? opportunity : undefined) },
    evidence: { findByIds: (ids) => (ids.includes(evidence.id) ? [evidence] : []) },
    appPaths: { reports: directory },
    now: () => new Date('2026-12-07T00:00:00.000Z'),
    createId: () => 'export-1',
    ...overrides,
  };
}

describe('buildPersistedReportDocument', () => {
  it('rebuilds only facts persisted in the database', () => {
    const document = buildPersistedReportDocument(report, {
      opportunities: [opportunity],
      evidence: [evidence],
    });

    expect(document.title).toContain('Travel organizer');
    expect(document.opportunity).toContain('Compression packing cube');
    expect(document.sources).toEqual([
      {
        title: 'price',
        url: 'https://example.com/listing',
        note: '2026-12-01T00:00:00.000Z',
      },
    ]);
    expect(document.risks?.some((risk) => risk.includes('1 条报告证据'))).toBe(true);
    expect(document.risks?.some((risk) => risk.includes('未随报告记录持久化'))).toBe(true);
    expect(document.opportunityIds).toEqual(['opp-1']);
    expect(document.evidenceIds).toEqual(['ev-1', 'ev-9']);
  });
});

describe('reports.list IPC handler', () => {
  it('passes task and format filters with the default pagination', async () => {
    const listReportRecords = vi.fn(() => [history[2]!]);
    const handlers = createReportsIpcHandlers(
      dependencies({
        research: { findReport: () => undefined, listReportRecords },
      }),
    );

    await expect(
      handlers['reports.list']({ taskId: 'task-1', format: 'markdown' }),
    ).resolves.toEqual([history[2]]);
    expect(listReportRecords).toHaveBeenCalledWith({
      taskId: 'task-1',
      format: 'markdown',
      limit: 50,
      offset: 0,
    });
  });

  it('honors explicit limit and offset', async () => {
    const listReportRecords = vi.fn(() => []);
    const handlers = createReportsIpcHandlers(
      dependencies({
        research: { findReport: () => undefined, listReportRecords },
      }),
    );

    await expect(handlers['reports.list']({ limit: 5, offset: 10 })).resolves.toEqual([]);
    expect(listReportRecords).toHaveBeenCalledWith({ limit: 5, offset: 10 });
  });

  it('filters by opportunity before applying pagination', async () => {
    const listReportRecords = vi.fn(() => history);
    const handlers = createReportsIpcHandlers(
      dependencies({
        research: { findReport: () => undefined, listReportRecords },
      }),
    );

    const result = await handlers['reports.list']({
      opportunityId: 'opp-1',
      limit: 1,
      offset: 1,
    });

    expect(result.map((record) => record.id)).toEqual(['report-3']);
    // Pagination happens in memory after the opportunity filter.
    expect(listReportRecords).toHaveBeenCalledWith({});
  });
});

describe('reports.export IPC handler', () => {
  it('loads the persisted report and exports the requested format', async () => {
    const handlers = createReportsIpcHandlers(dependencies());
    const result = await handlers['reports.export']({
      reportId: 'report-1',
      format: 'markdown',
    });

    expect(result).toMatchObject({
      id: 'export-1',
      taskId: 'task-1',
      opportunityIds: ['opp-1'],
      format: 'markdown',
      generatedAt: '2026-12-07T00:00:00.000Z',
      evidenceIds: ['ev-1'],
    });
    await expect(readFile(result.filePath, 'utf8')).resolves.toContain('Travel organizer');
  });

  it('uses the injected PDF renderer', async () => {
    const handlers = createReportsIpcHandlers(
      dependencies({
        pdfRenderer: async ({ html }) => {
          expect(html).toContain('Travel organizer');
          return Buffer.from('%PDF-1.7 report');
        },
      }),
    );

    const result = await handlers['reports.export']({
      reportId: 'report-1',
      format: 'pdf',
    });

    expect(result.filePath.endsWith('.pdf')).toBe(true);
    await expect(readFile(result.filePath, 'utf8')).resolves.toBe('%PDF-1.7 report');
  });

  it('rejects an unknown report id', async () => {
    const handlers = createReportsIpcHandlers(dependencies());

    await expect(
      handlers['reports.export']({ reportId: 'missing', format: 'markdown' }),
    ).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    } satisfies Partial<AppError>);
  });

  it('reports PDF as not implemented when no Electron adapter is injected', async () => {
    const handlers = createReportsIpcHandlers(dependencies());

    await expect(
      handlers['reports.export']({ reportId: 'report-1', format: 'pdf' }),
    ).rejects.toMatchObject({
      code: 'NOT_IMPLEMENTED',
    } satisfies Partial<AppError>);
  });
});
