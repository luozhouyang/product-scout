import { rm } from 'node:fs/promises';
import { resolve, sep } from 'node:path';

import type {
  Evidence,
  IpcInput,
  IpcOutput,
  Opportunity,
  ReportFormat,
  ResearchReport,
} from '@product-intelligence/contracts';
import { AppError } from '@product-intelligence/shared';

import {
  ReportService,
  ReportServiceError,
  type PdfRenderer,
  type ReportExportData,
} from '../../services/report-service.ts';

/**
 * `reports.*` IPC handlers.
 *
 * `reports.list` returns persisted report records (optionally filtered by task,
 * opportunity or format) newest first. `reports.export` receives only
 * `{ reportId, format }` from the renderer: the handler loads the persisted
 * report record from the research repository, rebuilds a document from related
 * opportunities/evidence (never inventing section prose), and generates the
 * requested format under `appPaths.reports`.
 *
 * Registration is intentionally not performed here (Task 2.4 owns the router).
 * Wire it with:
 *
 *   'reports.list': fromMap('reports.list', (input) => reports['reports.list'](input))
 *   'reports.export': fromMap('reports.export', (input) => reports['reports.export'](input))
 */

export const REPORTS_IPC_CHANNELS = [
  'reports.list',
  'reports.export',
  'reports.delete',
  'reports.open',
] as const;

export type ReportsIpcChannel = (typeof REPORTS_IPC_CHANNELS)[number];

export type ReportsIpcHandlers = {
  [K in ReportsIpcChannel]: (input: IpcInput<K>) => Promise<IpcOutput<K>>;
};

export interface ReportListQuery {
  taskId?: string | undefined;
  format?: ReportFormat | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
}

export interface ReportRecordSource {
  findReport(id: string): ResearchReport | undefined;
  listReportRecords(query?: ReportListQuery): ResearchReport[];
  /** Deletes the persisted record; returns `false` when it was absent. */
  deleteReport(id: string): boolean;
}

export interface OpportunityRecordSource {
  findById(id: string): Opportunity | undefined;
}

export interface EvidenceRecordSource {
  findByIds(ids: string[]): Evidence[];
}

export interface ReportsIpcDependencies {
  research: ReportRecordSource;
  opportunities?: OpportunityRecordSource | undefined;
  evidence?: EvidenceRecordSource | undefined;
  appPaths: { reports: string };
  pdfRenderer?: PdfRenderer | undefined;
  /** Electron's `shell.openPath`; resolves to an empty string on success. */
  openPath?: ((filePath: string) => Promise<string>) | undefined;
  now?: (() => Date) | undefined;
  createId?: (() => string) | undefined;
}

export interface PersistedReportSources {
  opportunities: readonly Opportunity[];
  evidence: readonly Evidence[];
}

function evidenceSummary(evidence: Evidence): string | undefined {
  return evidence.methodology ?? evidence.normalizedValue ?? evidence.rawValue;
}

function evidenceTitle(evidence: Evidence): string | undefined {
  return evidence.fieldPath ?? evidence.sourceId ?? evidence.id;
}

/**
 * Rebuilds the format-neutral document from persisted rows.
 *
 * Only facts that exist in SQLite are rendered. Sections the schema does not
 * persist (customers, market performance, competition, profit, sourcing, entry
 * plan) stay empty and the report engine prints `无可用数据`; the risk section
 * calls the gap out explicitly.
 */
export function buildPersistedReportDocument(
  report: ResearchReport,
  sources: PersistedReportSources,
): ReportExportData {
  const opportunityNames = sources.opportunities
    .map((opportunity) => opportunity.name.trim())
    .filter((name) => name.length > 0);
  const title =
    opportunityNames.length === 0
      ? `商品机会研究报告 ${report.id}`
      : `商品机会研究报告：${opportunityNames.join('、')}`;

  const opportunityLines = sources.opportunities.map((opportunity) => {
    const score = opportunity.score === undefined ? '' : `，评分 ${opportunity.score}`;
    const description =
      opportunity.description === undefined ? '' : `：${opportunity.description.trim()}`;
    return `${opportunity.name.trim()}${score}${description}`;
  });

  const risks: string[] = [];
  const missingEvidence = Math.max(0, report.evidenceIds.length - sources.evidence.length);
  if (missingEvidence > 0) {
    risks.push(`数据缺口：${missingEvidence} 条报告证据在数据库中不存在。`);
  }
  const missingOpportunities = Math.max(
    0,
    report.opportunityIds.length - sources.opportunities.length,
  );
  if (missingOpportunities > 0) {
    risks.push(`数据缺口：${missingOpportunities} 个报告机会在数据库中不存在。`);
  }
  risks.push(
    '数据缺口：目标消费者、市场表现、竞争格局、利润测算、采购与进入计划未随报告记录持久化。',
  );

  return {
    taskId: report.taskId,
    title,
    executiveSummary: `本报告从本地数据库重建：${sources.opportunities.length} 个机会，${sources.evidence.length} 条证据。`,
    ...(opportunityLines.length > 0 ? { opportunity: opportunityLines.join('\n') } : {}),
    sources: sources.evidence.map((evidence) => ({
      title: evidenceTitle(evidence),
      url: evidence.sourceUrl,
      note: evidence.observedAt,
    })),
    risks,
    evidence: sources.evidence.map((evidence) => ({
      id: evidence.id,
      title: evidenceTitle(evidence),
      sourceType: evidence.sourceType,
      sourceUrl: evidence.sourceUrl,
      observedAt: evidence.observedAt,
      confidence: evidence.confidence,
      summary: evidenceSummary(evidence),
    })),
    opportunities: sources.opportunities.map((opportunity) => ({
      id: opportunity.id,
      name: opportunity.name,
      market: opportunity.targetMarkets[0],
      score: opportunity.score,
      confidence: opportunity.confidence,
      description: opportunity.description,
    })),
    opportunityIds: report.opportunityIds,
    evidenceIds: report.evidenceIds,
  };
}

function loadSources(
  report: ResearchReport,
  dependencies: ReportsIpcDependencies,
): PersistedReportSources {
  const opportunities = report.opportunityIds
    .map((id) => dependencies.opportunities?.findById(id))
    .filter((opportunity): opportunity is Opportunity => opportunity !== undefined);

  const foundEvidence =
    dependencies.evidence === undefined
      ? []
      : dependencies.evidence.findByIds([...report.evidenceIds]);
  const evidenceById = new Map(foundEvidence.map((entry) => [entry.id, entry]));
  const evidence = report.evidenceIds
    .map((id) => evidenceById.get(id))
    .filter((entry): entry is Evidence => entry !== undefined);

  return { opportunities, evidence };
}

function isInside(base: string, candidate: string): boolean {
  const normalizedBase = base.endsWith(sep) ? base : `${base}${sep}`;
  return candidate === base || candidate.startsWith(normalizedBase);
}

/**
 * Resolves a report's file path and refuses anything outside `reportsDir`.
 * The `reports.dir` layout is the only place exports are ever written, so a
 * record pointing elsewhere is treated as invalid input, not opened or deleted.
 */
function reportFilePathInside(reportsDir: string, filePath: string): string | undefined {
  const root = resolve(reportsDir);
  const candidate = resolve(filePath);
  return isInside(root, candidate) ? candidate : undefined;
}

function requireReportFile(reportsDir: string, filePath: string): string {
  const inside = reportFilePathInside(reportsDir, filePath);
  if (inside === undefined) {
    throw new AppError('INVALID_INPUT', 'report file is outside the reports directory', {
      context: { reason: 'unsafe_path' },
    });
  }
  return inside;
}

function asAppError(error: unknown): AppError {
  if (error instanceof ReportServiceError) {
    const code =
      error.code === 'invalid_input'
        ? 'INVALID_INPUT'
        : error.code === 'pdf_unavailable'
          ? 'NOT_IMPLEMENTED'
          : 'INTERNAL_ERROR';
    return new AppError(code, error.message, {
      cause: error,
      context: { reason: error.code },
    });
  }
  return new AppError('INTERNAL_ERROR', 'Report export failed', { cause: error });
}

/** Creates the `reports.*` handler map. The router owns registration. */
export function createReportsIpcHandlers(dependencies: ReportsIpcDependencies): ReportsIpcHandlers {
  const service = new ReportService({
    reportsDir: dependencies.appPaths.reports,
    ...(dependencies.pdfRenderer === undefined ? {} : { pdfRenderer: dependencies.pdfRenderer }),
    ...(dependencies.now === undefined ? {} : { now: dependencies.now }),
    ...(dependencies.createId === undefined ? {} : { createId: dependencies.createId }),
  });

  return {
    'reports.list': async (input) => {
      const limit = input.limit ?? 50;
      const offset = input.offset ?? 0;
      const opportunityId = input.opportunityId;

      // Opportunity ids are stored as JSON, so they cannot be filtered in SQL.
      // Fetch the task/format slice first, filter by opportunity, then page so
      // `limit` always counts matching rows rather than pre-filter rows.
      const query: ReportListQuery = {
        ...(input.taskId === undefined ? {} : { taskId: input.taskId }),
        ...(input.format === undefined ? {} : { format: input.format }),
        ...(opportunityId === undefined ? { limit, offset } : {}),
      };
      const reports = dependencies.research.listReportRecords(query);

      if (opportunityId === undefined) {
        return reports;
      }

      return reports
        .filter((report) => report.opportunityIds.includes(opportunityId))
        .slice(offset, offset + limit);
    },
    'reports.export': async (input) => {
      const report = dependencies.research.findReport(input.reportId);
      if (report === undefined) {
        throw new AppError('INVALID_INPUT', `report not found: ${input.reportId}`, {
          context: { reason: 'not_found', reportId: input.reportId },
        });
      }

      try {
        return await service.export(
          input.format,
          buildPersistedReportDocument(report, loadSources(report, dependencies)),
        );
      } catch (error) {
        throw asAppError(error);
      }
    },
    'reports.delete': async (input) => {
      const report = dependencies.research.findReport(input.reportId);
      if (report === undefined) {
        return { deleted: false };
      }

      // Only files that resolve inside the reports directory are removed. A
      // record pointing elsewhere still loses its row, but its file is never
      // touched, so a corrupted path cannot delete arbitrary user files.
      const filePath = reportFilePathInside(dependencies.appPaths.reports, report.filePath);
      if (filePath !== undefined) {
        await rm(filePath, { force: true });
      }

      return { deleted: dependencies.research.deleteReport(input.reportId) };
    },
    'reports.open': async (input) => {
      const report = dependencies.research.findReport(input.reportId);
      if (report === undefined) {
        throw new AppError('INVALID_INPUT', `report not found: ${input.reportId}`, {
          context: { reason: 'not_found', reportId: input.reportId },
        });
      }
      if (dependencies.openPath === undefined) {
        throw new AppError('NOT_IMPLEMENTED', 'Opening reports is not available yet');
      }

      const filePath = requireReportFile(dependencies.appPaths.reports, report.filePath);
      // Electron's `shell.openPath` resolves to '' on success, otherwise a
      // human-readable error; only a successful launch reports `opened: true`.
      return { opened: (await dependencies.openPath(filePath)) === '' };
    },
  };
}
