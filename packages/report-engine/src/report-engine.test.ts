import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';

import { generateCsvReport } from './generators/csv.ts';
import { generateHtmlReport } from './generators/html.ts';
import { generateMarkdownReport } from './generators/markdown.ts';
import { generateXlsxReport } from './generators/xlsx.ts';
import {
  REPORT_SECTION_DEFINITIONS,
  buildReportSections,
  type ReportDocument,
} from './templates/sections.ts';

const document: ReportDocument = {
  title: 'Opportunity Report',
  generatedAt: '2026-12-07T00:00:00.000Z',
  executiveSummary: 'Summary',
  opportunity: 'Opportunity',
  customers: 'Customers',
  market: 'Market',
  competition: 'Competition',
  profit: 'Profit',
  sourcing: 'Sourcing',
  entryPlan: 'Entry',
  sources: ['https://example.com'],
  risks: ['Risk'],
  sectionEvidence: {
    executiveSummary: ['ev-1'],
    competition: ['ev-2'],
  },
  evidence: [
    {
      id: 'ev-1',
      title: 'Marketplace observations',
      sourceType: 'marketplace',
      sourceUrl: 'https://example.com/observations',
      observedAt: '2026-12-01T00:00:00.000Z',
      confidence: 0.8,
      summary: 'Median price and review counts',
    },
    {
      id: 'ev-2',
      title: 'Competitor scan',
      sourceType: 'third_party',
      sourceUrl: 'https://example.com/competitors',
      confidence: 0.6,
    },
  ],
  opportunities: [
    {
      id: 'opp-1',
      name: 'Travel organizer',
      market: 'US',
      score: 82.5,
      confidence: 0.75,
      description: 'Packing cube with compression',
    },
  ],
  profitScenarios: [
    {
      id: 'profit-1',
      name: 'Base case',
      currency: 'USD',
      sellingPrice: 29.99,
      quantity: 100,
      netProfit: 410,
      netMargin: 0.1367,
    },
  ],
};

describe('generateMarkdownReport', () => {
  it('includes all ten required sections in their canonical order', () => {
    const markdown = generateMarkdownReport(document);

    let previous = -1;
    for (const heading of [
      '## 执行摘要',
      '## 商品机会概述',
      '## 目标消费者',
      '## 市场表现',
      '## 竞争格局',
      '## 利润测算',
      '## 采购和差异化建议',
      '## 市场进入计划',
      '## 数据来源',
      '## 风险和不确定性',
    ]) {
      const index = markdown.indexOf(heading);
      expect(index).toBeGreaterThan(previous);
      previous = index;
    }
  });

  it('renders section evidence references and the evidence appendix', () => {
    const markdown = generateMarkdownReport(document);

    expect(markdown).toContain('证据：`ev-1`');
    expect(markdown).toContain('证据：`ev-2`');
    expect(markdown).toContain('### 证据附录');
    expect(markdown).toContain('`ev-1` — Marketplace observations');
    expect(markdown).toContain('https://example.com/observations');
    expect(markdown).toContain('置信度 0.8');
  });

  it('is deterministic and renders missing sections explicitly', () => {
    const first = generateMarkdownReport({ title: 'Empty' });
    const second = generateMarkdownReport({ title: 'Empty' });

    expect(first).toBe(second);
    expect(first).toContain('无可用数据');
  });
});

describe('buildReportSections', () => {
  it('uses one fixed section list regardless of input property order', () => {
    const reordered: ReportDocument = {
      risks: ['Risk'],
      sources: ['https://example.com'],
      entryPlan: 'Entry',
      sourcing: 'Sourcing',
      profit: 'Profit',
      competition: 'Competition',
      market: 'Market',
      customers: 'Customers',
      opportunity: 'Opportunity',
      executiveSummary: 'Summary',
      title: 'Reordered',
    };

    expect(buildReportSections(reordered).map((section) => section.key)).toEqual(
      REPORT_SECTION_DEFINITIONS.map((definition) => definition.key),
    );
  });

  it('keeps evidence ids from the input without inventing new ones', () => {
    const sections = buildReportSections(document);
    const ids = sections.flatMap((section) => section.evidenceIds);

    expect(ids).toEqual(['ev-1', 'ev-2']);
  });
});

describe('generateHtmlReport', () => {
  it('escapes user content and never loads remote resources', () => {
    const html = generateHtmlReport({
      title: '<script>alert("title")</script>',
      executiveSummary: 'A & B <img src=x onerror=alert(1)>',
      risks: ['<b>risk</b>'],
      sources: ['https://example.com/?a=1&b=2'],
    });

    expect(html).toContain('&lt;script&gt;alert(&quot;title&quot;)&lt;/script&gt;');
    expect(html).toContain('A &amp; B &lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('&lt;b&gt;risk&lt;/b&gt;');
    expect(html).not.toContain('<script>alert');
    expect(html).not.toContain('onerror=alert(1)>');
    expect(html).not.toMatch(/<link[^>]+href=/i);
    expect(html).not.toMatch(/@import/i);
  });

  it('contains the canonical headings and an embedded stylesheet', () => {
    const html = generateHtmlReport(document);

    for (const definition of REPORT_SECTION_DEFINITIONS) {
      expect(html).toContain(`<h2>${definition.heading}</h2>`);
    }
    expect(html).toContain('<style>');
    expect(html).toContain('lang="zh-CN"');
  });
});

describe('generateCsvReport', () => {
  it('escapes commas, quotes and line breaks while keeping section order', () => {
    const csv = generateCsvReport({
      title: 'CSV Report',
      executiveSummary: 'line one, "quoted"\nline two',
      risks: ['Risk, with comma'],
    });

    expect(csv).toContain('"line one, ""quoted""\nline two"');
    expect(csv).toContain('"Risk, with comma"');
    expect(csv.split('\n')[0]).toBe('section,heading,content,evidence');

    const executiveIndex = csv.indexOf('执行摘要');
    const riskIndex = csv.indexOf('风险和不确定性');
    expect(executiveIndex).toBeGreaterThan(-1);
    expect(riskIndex).toBeGreaterThan(executiveIndex);
  });

  it('is deterministic', () => {
    expect(generateCsvReport(document)).toBe(generateCsvReport(document));
  });
});

describe('generateXlsxReport', () => {
  it('writes the required sheets with deterministic rows', () => {
    const buffer = generateXlsxReport(document);
    expect(buffer.subarray(0, 2).toString('latin1')).toBe('PK');

    const workbook = XLSX.read(buffer, { type: 'buffer' });
    expect(workbook.SheetNames).toEqual([
      'Summary',
      'Opportunities',
      'Profit Scenarios',
      'Evidence',
    ]);

    const summary = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets['Summary']!, {
      header: 1,
      blankrows: false,
    });
    expect(summary[0]).toEqual(['Section', 'Heading', 'Content', 'Evidence']);
    expect(summary.slice(1).map((row) => row[1])).toEqual(
      REPORT_SECTION_DEFINITIONS.map((definition) => definition.heading),
    );

    const opportunities = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets['Opportunities']!, {
      header: 1,
      blankrows: false,
    });
    expect(opportunities[0]).toEqual([
      'ID',
      'Name',
      'Market',
      'Score',
      'Confidence',
      'Description',
    ]);
    expect(opportunities[1]).toEqual([
      'opp-1',
      'Travel organizer',
      'US',
      82.5,
      0.75,
      'Packing cube with compression',
    ]);

    const evidence = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets['Evidence']!, {
      header: 1,
      blankrows: false,
    });
    expect(evidence[0]).toEqual([
      'ID',
      'Title',
      'Type',
      'URL',
      'Observed At',
      'Confidence',
      'Summary',
    ]);
    expect(evidence.slice(1).map((row) => row[0])).toEqual(['ev-1', 'ev-2']);
  });
});
