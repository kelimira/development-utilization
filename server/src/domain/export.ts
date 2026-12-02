import type { Report } from '@dev-util/shared';

const FORMULA = /^[=+\-@|\t\r\n]/;

export function csvCell(raw: unknown): string {
  let s = raw == null ? '' : String(raw);
  if (FORMULA.test(s) || FORMULA.test(s.trimStart())) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: unknown[][]): string {
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function mdEscape(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/[\\`*_{}[\]|]/g, (c) => `\\${c}`)
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export const mdLink = (text: string, url: string): string => (url.startsWith('https://github.com/') && !/[\s()<>]/.test(url) ? `[${mdEscape(text)}](${url})` : mdEscape(text));

export function toMarkdown(report: Report): string {
  const s = report.summary;
  const lines = [
    `# ${mdEscape(report.team)} utilization report`,
    `${report.from} to ${report.to} (weeks run Mon-Sun UTC)`,
    '',
    mdEscape(s.headline),
    '',
    '| Week | Utilization % | Throughput | Cycle P50 (days) | Unplanned share |',
    '|---|---|---|---|---|',
    ...report.weeks.map((w) => `| ${mdEscape(w.weekStart)} | ${w.utilizationPct} | ${w.throughput} | ${w.cycleP50 ?? ''} | ${w.unplannedShare} |`),
  ];
  if (report.individuals) {
    lines.push('', '| Developer | Utilization % | Throughput | Reviews |', '|---|---|---|---|');
    for (const d of report.individuals) lines.push(`| ${mdEscape(d.login)} | ${d.metrics.utilizationPct} | ${d.metrics.throughput} | ${d.metrics.reviewLoad} |`);
  }
  lines.push('', 'Assignees reflect the last synced snapshot, not assignment history.');
  return lines.join('\n') + '\n';
}

export function reportCsv(report: Report): string {
  const rows: unknown[][] = [['week_start', 'utilization_pct', 'throughput', 'cycle_p50_days', 'unplanned_share'], ...report.weeks.map((w) => [w.weekStart, w.utilizationPct, w.throughput, w.cycleP50 ?? '', w.unplannedShare])];
  if (report.individuals) rows.push([], ['developer', 'utilization_pct', 'throughput', 'reviews'], ...report.individuals.map((d) => [d.login, d.metrics.utilizationPct, d.metrics.throughput, d.metrics.reviewLoad]));
  return toCsv(rows);
}

export function safeFilename(name: string): string {
  const s = name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return s || 'team';
}
