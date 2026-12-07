import {
  buildReportSections,
  formatEvidence,
  type ReportDocument,
  type ReportSection,
} from '../templates/sections.ts';

/**
 * Markdown report (architecture §15.6).
 *
 * Uses the canonical section list from `templates/sections.ts`; the ten
 * headings are stable and always present, even when a section has no data.
 */
export function generateMarkdownReport(document: ReportDocument): string {
  const lines: string[] = [`# ${document.title.trim()}`];

  if (document.generatedAt !== undefined && document.generatedAt.trim().length > 0) {
    lines.push('', `生成时间：${document.generatedAt.trim()}`);
  }

  for (const section of buildReportSections(document)) {
    lines.push('', `## ${section.heading}`);
    if (section.content.length > 0) {
      lines.push('', section.content);
    }
    if (section.list.length > 0) {
      lines.push('', ...section.list.map((item) => `- ${item}`));
    }
    if (section.evidenceIds.length > 0) {
      lines.push('', `证据：${section.evidenceIds.map((id) => `\`${id}\``).join(', ')}`);
    }
  }

  const evidence = document.evidence ?? [];
  if (evidence.length > 0) {
    lines.push('', '### 证据附录', '');
    for (const entry of evidence) {
      lines.push(`- ${formatEvidence(entry)}`);
    }
  }

  return `${lines.join('\n')}\n`;
}

/** Exposed for CSV/XLSX generators that need the same source/evidence text. */
export function sectionContentWithEvidence(
  section: ReportSection,
  document: ReportDocument,
): string {
  const parts = [section.content, ...section.list].filter((part) => part.trim().length > 0);

  if (section.key === 'sources' && (document.evidence?.length ?? 0) > 0) {
    parts.push('证据附录', ...(document.evidence ?? []).map((entry) => formatEvidence(entry)));
  }

  return parts.join('\n');
}
