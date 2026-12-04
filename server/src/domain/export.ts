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

const STATUS = { done: 'Done', 'on-track': 'On track', 'at-risk': 'At risk', late: 'Off track', unscheduled: 'Unscheduled' } as const;
const KIND = { milestone: 'Milestone', epic: 'Epic', repo: 'No initiative' } as const;

export function toMarkdown(report: Report): string {
  const s = report.summary;
  const lines = [`# ${mdEscape(report.team)} utilization report`, `${report.from} to ${report.to} (weeks run Mon-Sun UTC)`, '', mdEscape(s.headline)];
  if (report.highlights?.length) lines.push('', '## Highlights', ...report.highlights.map((h) => `- ${mdEscape(h)}`));
  const a = report.allocation;
  const tracked = a ? a.byType.feature + a.byType.bug + a.byType.chore + a.byType.review : 0;
  if (a && tracked > 0) {
    const pc = (n: number): string => `${Math.round((n / tracked) * 100)}%`;
    lines.push('', '## Where the time went', `${a.trackedDays} of ${a.availableDays} available developer-days show GitHub activity.`, '', '| Work | Developer-days | Share |', '|---|---|---|');
    for (const [label, n] of [['Features', a.byType.feature], ['Bugs', a.byType.bug], ['Chores', a.byType.chore], ['Code review', a.byType.review]] as const) lines.push(`| ${label} | ${n} | ${pc(n)} |`);
    lines.push('', '| Initiative | Type | Developer-days | Items shipped |', '|---|---|---|---|');
    for (const i of report.initiatives ?? []) lines.push(`| ${mdEscape(i.key)} | ${KIND[i.kind]} | ${i.days} | ${i.shipped} |`);
  }
  if (report.outlook?.length) {
    lines.push('', '## Roadmap outlook', '| Initiative | Progress | Due | Forecast | Status |', '|---|---|---|---|---|');
    for (const o of report.outlook) lines.push(`| ${mdEscape(o.key)} | ${o.done} of ${o.total} | ${o.dueOn ?? 'none'} | ${o.forecast ?? 'unscheduled'} | ${STATUS[o.status]} |`);
  }
  if (report.risks?.length) lines.push('', '## Risks today', ...report.risks.map((r) => `- **${mdEscape(r.title)}**${r.item ? ` (${mdLink(`${r.item.ref} ${r.item.title}`, r.item.url)})` : ''}. ${mdEscape(r.detail)}`));
  lines.push(
    '',
    '## By week',
    '| Week | Utilization % | Throughput | Features | Bugs | Chores | Cycle P50 (days) | Unplanned share |',
    '|---|---|---|---|---|---|---|---|',
    ...report.weeks.map((w) => `| ${mdEscape(w.weekStart)} | ${w.utilizationPct} | ${w.throughput} | ${w.breakdown?.feature ?? ''} | ${w.breakdown?.bug ?? ''} | ${w.breakdown?.chore ?? ''} | ${w.cycleP50 ?? ''} | ${w.unplannedShare} |`),
  );
  if (report.individuals) {
    lines.push('', '## By developer', '| Developer | Utilization % | Throughput | Reviews |', '|---|---|---|---|');
    for (const d of report.individuals) lines.push(`| ${mdEscape(d.login)} | ${d.metrics.utilizationPct} | ${d.metrics.throughput} | ${d.metrics.reviewLoad} |`);
  }
  lines.push('', 'Utilization is the share of available working days with GitHub activity. A day counts when a pull request is in flight, an issue is closed or a review is given. Assignees reflect the last synced snapshot, not assignment history.');
  return lines.join('\n') + '\n';
}

export function reportCsv(report: Report): string {
  const rows: unknown[][] = [
    ['week_start', 'utilization_pct', 'throughput', 'features', 'bugs', 'chores', 'cycle_p50_days', 'unplanned_share'],
    ...report.weeks.map((w) => [w.weekStart, w.utilizationPct, w.throughput, w.breakdown?.feature ?? '', w.breakdown?.bug ?? '', w.breakdown?.chore ?? '', w.cycleP50 ?? '', w.unplannedShare]),
  ];
  if (report.initiatives?.length) rows.push([], ['initiative', 'type', 'developer_days', 'items_shipped'], ...report.initiatives.map((i) => [i.key, i.kind, i.days, i.shipped]));
  if (report.individuals) rows.push([], ['developer', 'utilization_pct', 'throughput', 'reviews'], ...report.individuals.map((d) => [d.login, d.metrics.utilizationPct, d.metrics.throughput, d.metrics.reviewLoad]));
  return toCsv(rows);
}

export function safeFilename(name: string): string {
  const s = name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return s || 'team';
}
