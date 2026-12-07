import {
  buildReportSections,
  formatSectionEvidence,
  type ReportDocument,
} from '../templates/sections.ts';
import { sectionContentWithEvidence } from './markdown.ts';

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

function escapeCsvField(value: string): string {
  // Spreadsheet applications evaluate cells starting with these characters as
  // formulas even when quoted. Prefix with an apostrophe so scraped marketplace
  // text can never become a formula/DDE payload.
  const safe = FORMULA_PREFIX.test(value) ? `'${value}` : value;
  if (!/[",\n\r]/.test(safe)) {
    return safe;
  }
  return `"${safe.replaceAll('"', '""')}"`;
}

/**
 * Section-oriented CSV export.
 *
 * Every section is one row, in canonical order. Fields containing commas,
 * quotes or line breaks are quoted and inner quotes doubled (RFC 4180), so the
 * resulting file opens correctly in spreadsheet tools without mangling text.
 * Formula-like prefixes are neutralized before quoting.
 */
export function generateCsvReport(document: ReportDocument): string {
  const rows: string[][] = [['section', 'heading', 'content', 'evidence']];

  for (const section of buildReportSections(document)) {
    rows.push([
      section.key,
      section.heading,
      sectionContentWithEvidence(section, document),
      formatSectionEvidence(section),
    ]);
  }

  return rows.map((row) => row.map(escapeCsvField).join(',')).join('\n');
}
