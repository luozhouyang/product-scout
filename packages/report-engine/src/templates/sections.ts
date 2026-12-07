/**
 * Canonical report section model (architecture §15.6).
 *
 * Every format is generated from this single list, in this order, so a report
 * never reorders itself between Markdown, HTML, CSV or XLSX. Section content is
 * data supplied by the caller; the report engine does not synthesize claims.
 */

export const REPORT_SECTION_DEFINITIONS = [
  { key: 'executiveSummary', heading: '执行摘要', field: 'executiveSummary' },
  { key: 'opportunity', heading: '商品机会概述', field: 'opportunity' },
  { key: 'customers', heading: '目标消费者', field: 'customers' },
  { key: 'market', heading: '市场表现', field: 'market' },
  { key: 'competition', heading: '竞争格局', field: 'competition' },
  { key: 'profit', heading: '利润测算', field: 'profit' },
  { key: 'sourcing', heading: '采购和差异化建议', field: 'sourcing' },
  { key: 'entryPlan', heading: '市场进入计划', field: 'entryPlan' },
  { key: 'sources', heading: '数据来源', field: 'sources' },
  { key: 'risks', heading: '风险和不确定性', field: 'risks' },
] as const;

export type ReportSectionKey = (typeof REPORT_SECTION_DEFINITIONS)[number]['key'];

export interface ReportSource {
  title?: string | undefined;
  url?: string | undefined;
  note?: string | undefined;
}

export type ReportSourceInput = string | ReportSource;

export interface ReportEvidence {
  id: string;
  title?: string | undefined;
  sourceType?: string | undefined;
  sourceUrl?: string | undefined;
  observedAt?: string | undefined;
  confidence?: number | undefined;
  summary?: string | undefined;
}

export interface ReportOpportunity {
  id?: string | undefined;
  name: string;
  market?: string | undefined;
  score?: number | undefined;
  confidence?: number | undefined;
  description?: string | undefined;
}

export interface ReportProfitScenario {
  id?: string | undefined;
  name: string;
  currency?: string | undefined;
  sellingPrice?: number | undefined;
  quantity?: number | undefined;
  netProfit?: number | undefined;
  netMargin?: number | undefined;
}

export interface ReportDocument {
  title: string;
  generatedAt?: string | undefined;
  executiveSummary?: string | undefined;
  opportunity?: string | undefined;
  customers?: string | undefined;
  market?: string | undefined;
  competition?: string | undefined;
  profit?: string | undefined;
  sourcing?: string | undefined;
  entryPlan?: string | undefined;
  sources?: readonly ReportSourceInput[] | undefined;
  risks?: readonly string[] | undefined;
  /** Evidence ids attached to a specific section, rendered beside it. */
  sectionEvidence?: Partial<Record<ReportSectionKey, readonly string[]>> | undefined;
  /** Data-source appendix rendered after the ten required sections. */
  evidence?: readonly ReportEvidence[] | undefined;
  opportunities?: readonly ReportOpportunity[] | undefined;
  profitScenarios?: readonly ReportProfitScenario[] | undefined;
}

export interface ReportSection {
  key: ReportSectionKey;
  heading: string;
  /** Free-form section body. Empty for list-only sections. */
  content: string;
  /** Bullet lines (sources and risks), rendered as a list by rich formats. */
  list: string[];
  /** Evidence ids supporting this section that exist in the appendix. */
  evidenceIds: string[];
  /** Referenced evidence ids with no matching appendix row. */
  missingEvidenceIds: string[];
}

export const MISSING_SECTION_TEXT = '无可用数据';

function uniqueNonBlank(values: readonly string[] | undefined): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const value of values ?? []) {
    const trimmed = value.trim();
    if (trimmed.length === 0 || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

function formatSource(source: ReportSourceInput): string {
  if (typeof source === 'string') {
    return source.trim();
  }

  const title = source.title?.trim() ?? '';
  const url = source.url?.trim() ?? '';
  const note = source.note?.trim() ?? '';
  return [title, url, note].filter((part) => part.length > 0).join(' — ');
}

function sectionText(document: ReportDocument, key: ReportSectionKey): string {
  switch (key) {
    case 'executiveSummary':
      return document.executiveSummary?.trim() ?? '';
    case 'opportunity':
      return document.opportunity?.trim() ?? '';
    case 'customers':
      return document.customers?.trim() ?? '';
    case 'market':
      return document.market?.trim() ?? '';
    case 'competition':
      return document.competition?.trim() ?? '';
    case 'profit':
      return document.profit?.trim() ?? '';
    case 'sourcing':
      return document.sourcing?.trim() ?? '';
    case 'entryPlan':
      return document.entryPlan?.trim() ?? '';
    case 'sources':
    case 'risks':
      return '';
  }
}

function sectionList(document: ReportDocument, key: ReportSectionKey): string[] {
  if (key === 'sources') {
    return uniqueNonBlank((document.sources ?? []).map(formatSource));
  }
  if (key === 'risks') {
    return uniqueNonBlank(document.risks ?? []);
  }
  return [];
}

/**
 * Builds the ten required sections in canonical order.
 *
 * A section with neither body nor bullets gets `无可用数据` instead of being
 * omitted, so a reader can tell "not analysed" apart from "analysed and empty".
 */
export function buildReportSections(document: ReportDocument): ReportSection[] {
  const knownEvidenceIds = new Set(
    (document.evidence ?? []).map((entry) => entry.id.trim()).filter((id) => id.length > 0),
  );

  return REPORT_SECTION_DEFINITIONS.map((definition) => {
    const content = sectionText(document, definition.key);
    const list = sectionList(document, definition.key);
    const requestedEvidenceIds = uniqueNonBlank(document.sectionEvidence?.[definition.key]);
    const evidenceIds = requestedEvidenceIds.filter((id) => knownEvidenceIds.has(id));
    const missingEvidenceIds = requestedEvidenceIds.filter((id) => !knownEvidenceIds.has(id));

    return {
      key: definition.key,
      heading: definition.heading,
      content: content.length > 0 ? content : list.length === 0 ? MISSING_SECTION_TEXT : '',
      list,
      evidenceIds,
      missingEvidenceIds,
    };
  });
}

/** Evidence column text shared by CSV/XLSX, including the missing marker. */
export function formatSectionEvidence(section: ReportSection): string {
  const known = section.evidenceIds.join('; ');
  const missing =
    section.missingEvidenceIds.length === 0
      ? ''
      : `缺少证据：${section.missingEvidenceIds.join('; ')}`;
  return [known, missing].filter((part) => part.length > 0).join('; ');
}

/** Formats one evidence row for the human-readable appendix. */
export function formatEvidence(evidence: ReportEvidence): string {
  const id = evidence.id.trim();
  const title = evidence.title?.trim() ?? '';
  const sourceType = evidence.sourceType?.trim() ?? '';
  const sourceUrl = evidence.sourceUrl?.trim() ?? '';
  const observedAt = evidence.observedAt?.trim() ?? '';
  const summary = evidence.summary?.trim() ?? '';

  const details: string[] = [];
  if (sourceType.length > 0) {
    details.push(sourceType);
  }
  if (sourceUrl.length > 0) {
    details.push(sourceUrl);
  }
  if (observedAt.length > 0) {
    details.push(`观测于 ${observedAt}`);
  }
  if (evidence.confidence !== undefined && Number.isFinite(evidence.confidence)) {
    details.push(`置信度 ${evidence.confidence}`);
  }
  if (summary.length > 0) {
    details.push(summary);
  }

  return [`\`${id}\``, title, details.join(' — ')].filter((part) => part.length > 0).join(' — ');
}
