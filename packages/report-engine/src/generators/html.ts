import { buildReportSections, formatEvidence, type ReportDocument } from '../templates/sections.ts';

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escapes user-supplied text for HTML text nodes and quoted attributes. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => HTML_ESCAPES[character] ?? character);
}

const STYLES = `
:root {
  color-scheme: light;
  --ink: #1f2933;
  --muted: #52606d;
  --rule: #d9e2ec;
  --accent: #246b5b;
  --paper: #ffffff;
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: var(--paper); color: var(--ink); }
body {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC",
    "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  font-size: 14px;
  line-height: 1.65;
  padding: 32px 40px 48px;
}
main { max-width: 920px; margin: 0 auto; }
h1 { font-size: 26px; line-height: 1.25; margin: 0 0 8px; letter-spacing: -0.01em; }
h2 {
  font-size: 18px;
  margin: 32px 0 12px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--rule);
  color: var(--accent);
}
h3 { font-size: 15px; margin: 24px 0 8px; }
p { margin: 0 0 10px; white-space: pre-wrap; }
ul { margin: 0 0 10px; padding-left: 22px; }
li { margin: 0 0 4px; white-space: pre-wrap; }
.generated, .muted { color: var(--muted); font-size: 12px; }
.evidence { color: var(--muted); font-size: 12px; margin-top: 8px; }
.evidence.missing { color: #9b2c2c; }
code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  background: #eef2f6;
  border-radius: 3px;
  padding: 1px 4px;
}
.appendix {
  margin-top: 36px;
  padding-top: 16px;
  border-top: 1px solid var(--rule);
}
section { break-inside: avoid-page; }
@page { margin: 18mm 16mm; }
@media print {
  body { padding: 0; font-size: 12px; }
  h2 { break-after: avoid-page; }
}
`.trim();

function paragraphs(content: string): string {
  return content
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0)
    .map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`)
    .join('');
}

function bulletList(items: readonly string[]): string {
  if (items.length === 0) {
    return '';
  }
  return `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`;
}

/**
 * Self-contained HTML for Electron `webContents.printToPDF`.
 *
 * All styling is inline in a single `<style>` block and no remote font, image
 * or stylesheet is referenced, so printing works offline. Every user-supplied
 * value passes through `escapeHtml`.
 */
export function generateHtmlReport(document: ReportDocument): string {
  const title = escapeHtml(document.title.trim());
  const sections = buildReportSections(document);
  const body: string[] = [];

  for (const section of sections) {
    body.push('<section>', `<h2>${escapeHtml(section.heading)}</h2>`);
    if (section.content.length > 0) {
      body.push(paragraphs(section.content));
    }
    body.push(bulletList(section.list));
    if (section.evidenceIds.length > 0) {
      body.push(
        `<p class="evidence">证据：${section.evidenceIds
          .map((id) => `<code>${escapeHtml(id)}</code>`)
          .join(', ')}</p>`,
      );
    }
    if (section.missingEvidenceIds.length > 0) {
      body.push(
        `<p class="evidence missing">缺少证据：${section.missingEvidenceIds
          .map((id) => `<code>${escapeHtml(id)}</code>`)
          .join(', ')}</p>`,
      );
    }
    body.push('</section>');
  }

  const evidence = document.evidence ?? [];
  if (evidence.length > 0) {
    body.push(
      '<section class="appendix">',
      '<h3>证据附录</h3>',
      bulletList(evidence.map((entry) => formatEvidence(entry))),
      '</section>',
    );
  }

  const generatedAt =
    document.generatedAt === undefined || document.generatedAt.trim().length === 0
      ? ''
      : `<p class="generated">生成时间：${escapeHtml(document.generatedAt.trim())}</p>`;

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
${STYLES}
</style>
</head>
<body>
<main>
<h1>${title}</h1>
${generatedAt}
${body.join('\n')}
</main>
</body>
</html>
`;
}
