import type { Report, WorkItem } from '@dev-util/shared';
import { completedBy, computeMetrics, isBot, isUnplanned, percentile, cycleDays } from './metrics.js';
import type { MetricOpts, Range } from './metrics.js';
import { addWeeks, isoDate, weekStarts } from './weeks.js';

export type ReportMember = { login: string; availabilityPct: number };
type Base = Omit<Report, 'sync' | 'warnings' | 'truncated'>;

export function buildReport(
  teamName: string,
  members: ReportMember[],
  items: WorkItem[],
  range: Range,
  holidays: ReadonlySet<string>,
  summaryOnly: boolean,
): Base {
  const devs = members.filter((m) => !isBot(m.login));
  const optsFor = (m: ReportMember): MetricOpts => ({ holidays, availabilityPct: m.availabilityPct });
  const weeks = weekStarts(range.from, range.to).map((w) => {
    const r: Range = { from: w < range.from ? range.from : w, to: addWeeks(w, 1) > range.to ? range.to : addWeeks(w, 1) };
    const done = dedupe(devs.flatMap((m) => completedBy(items, m.login, r)));
    const per = devs.map((m) => computeMetrics(items, m.login, r, optsFor(m)));
    return {
      weekStart: isoDate(w),
      utilizationPct: avg(per.map((m) => m.utilizationPct)),
      throughput: done.length,
      cycleP50: p(done, 50),
      unplannedShare: share(done, r),
    };
  });
  const done = dedupe(devs.flatMap((m) => completedBy(items, m.login, range)));
  const breakdown = { feature: 0, bug: 0, chore: 0 };
  for (const i of done) breakdown[i.workType]++;
  const total = devs.map((m) => computeMetrics(items, m.login, range, optsFor(m)));
  const utilizationPct = avg(total.map((m) => m.utilizationPct));
  const summary = {
    utilizationPct,
    throughput: done.length,
    cycleP50: p(done, 50),
    cycleP85: p(done, 85),
    unplannedShare: share(done, range),
    breakdown,
    headline: `${teamName} shipped ${done.length} items at ${utilizationPct}% utilization (${breakdown.feature} features, ${breakdown.bug} bugs, ${breakdown.chore} chores).`,
  };
  return {
    team: teamName,
    from: isoDate(range.from),
    to: isoDate(new Date(range.to.getTime() - 1)),
    summary,
    weeks,
    ...(summaryOnly ? {} : { individuals: devs.map((m, i) => ({ login: m.login, metrics: total[i]! })) }),
  };
}

const dedupe = (items: WorkItem[]): WorkItem[] => [...new Map(items.map((i) => [i.id, i])).values()];
const avg = (xs: number[]): number => (xs.length === 0 ? 0 : Math.round(xs.reduce((a, b) => a + b, 0) / xs.length));
const share = (done: WorkItem[], r: Range): number => (done.length === 0 ? 0 : Math.round((done.filter((i) => isUnplanned(i, r)).length / done.length) * 10) / 10);
const p = (done: WorkItem[], pct: number): number | null => {
  const v = percentile(done.map(cycleDays).filter((x): x is number => x != null), pct);
  return v == null ? null : Math.round(v * 10) / 10;
};
