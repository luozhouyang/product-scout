import * as XLSX from 'xlsx';

import { buildReportSections, type ReportDocument } from '../templates/sections.ts';
import { sectionContentWithEvidence } from './markdown.ts';

type Cell = string | number;

function cell(value: string | number | undefined): Cell {
  return value ?? '';
}

function addSheet(
  workbook: XLSX.WorkBook,
  name: string,
  rows: readonly (readonly Cell[])[],
  widths: readonly number[],
): void {
  const sheet = XLSX.utils.aoa_to_sheet(rows.map((row) => [...row]));
  sheet['!cols'] = widths.map((width) => ({ wch: width }));
  XLSX.utils.book_append_sheet(workbook, sheet, name);
}

/**
 * XLSX export (architecture §15.6).
 *
 * Summary rows come from the same canonical section list as every other
 * format. The three analysis sheets required by the brief (Opportunities,
 * Profit Scenarios, Evidence) follow in a fixed order; empty tables still get
 * their header row so a reader knows the analysis ran and found nothing.
 */
export function generateXlsxReport(document: ReportDocument): Buffer {
  const workbook = XLSX.utils.book_new();

  addSheet(
    workbook,
    'Summary',
    [
      ['Section', 'Heading', 'Content', 'Evidence'],
      ...buildReportSections(document).map((section) => [
        section.key,
        section.heading,
        sectionContentWithEvidence(section, document),
        section.evidenceIds.join('; '),
      ]),
    ],
    [22, 20, 80, 24],
  );

  addSheet(
    workbook,
    'Opportunities',
    [
      ['ID', 'Name', 'Market', 'Score', 'Confidence', 'Description'],
      ...(document.opportunities ?? []).map((opportunity) => [
        cell(opportunity.id),
        opportunity.name,
        cell(opportunity.market),
        cell(opportunity.score),
        cell(opportunity.confidence),
        cell(opportunity.description),
      ]),
    ],
    [28, 32, 10, 10, 12, 48],
  );

  addSheet(
    workbook,
    'Profit Scenarios',
    [
      ['ID', 'Name', 'Currency', 'Selling Price', 'Quantity', 'Net Profit', 'Net Margin'],
      ...(document.profitScenarios ?? []).map((scenario) => [
        cell(scenario.id),
        scenario.name,
        cell(scenario.currency),
        cell(scenario.sellingPrice),
        cell(scenario.quantity),
        cell(scenario.netProfit),
        cell(scenario.netMargin),
      ]),
    ],
    [28, 28, 10, 14, 10, 12, 12],
  );

  addSheet(
    workbook,
    'Evidence',
    [
      ['ID', 'Title', 'Type', 'URL', 'Observed At', 'Confidence', 'Summary'],
      ...(document.evidence ?? []).map((evidence) => [
        evidence.id,
        cell(evidence.title),
        cell(evidence.sourceType),
        cell(evidence.sourceUrl),
        cell(evidence.observedAt),
        cell(evidence.confidence),
        cell(evidence.summary),
      ]),
    ],
    [24, 36, 16, 48, 26, 12, 56],
  );

  return XLSX.write(workbook, {
    type: 'buffer',
    bookType: 'xlsx',
    compression: true,
  }) as Buffer;
}
