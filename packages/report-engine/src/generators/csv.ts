import { buildReportSections, type ReportDocument } from '../templates/sections.ts';
import { sectionContentWithEvidence } from './markdown.ts';

function escapeCsvField(value: string): string {
  if (!/[",\n\r]/.test(value)) {
    return value;
  }
  return `"${value.replaceAll('"', '""')}"`;
}

/**
 * Section-oriented CSV export.
 *
 * Every section is one row, in canonical order. Fields containing commas,
 * quotes or line breaks are quoted and inner quotes doubled (RFC 4180), so the
 * resulting file opens correctly in spreadsheet tools without mangling text.
 */
export function generateCsvReport(document: ReportDocument): string {
  const rows: string[][] = [['section', 'heading', 'content', 'evidence']];

  for (const section of buildReportSections(document)) {
    rows.push([
      section.key,
      section.heading,
      sectionContentWithEvidence(section, document),
      section.evidenceIds.join('; '),
    ]);
  }

  return rows.map((row) => row.map(escapeCsvField).join(',')).join('\n');
}
