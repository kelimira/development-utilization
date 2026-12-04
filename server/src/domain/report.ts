import type { Breakdown, Outlook, Report, ReportInitiative, ReportTotals, Signal, WorkItem } from '@dev-util/shared';
import { allocate, mergeAllocations, roundAllocation, utilizationOf } from './allocation.js';
import { initiativeId, initiativeOf } from './initiative.js';
import { shortDate } from './insights.js';
import { completedBy, computeMetrics, cycleDays, isBot, isUnplanned, percentile, reviewsBy } from './metrics.js';
import type { MetricOpts, Range } from './metrics.js';
import { addWeeks, isoDate, weekStarts } from './weeks.js';

export type ReportMember = { login: string; availabilityPct: number };
export type ReportExtras = { previous?: Range; outlook?: Outlook[]; risks?: Signal[] };
type Base = Omit<Report, 'sync' | 'warnings' | 'truncated'>;

const round1 = (n: number): number => Math.round(n * 10) / 10;
const dedupe = (items: WorkItem[]): WorkItem[] => [...new Map(items.map((i) => [i.id, i])).values()];
const share = (done: WorkItem[], r: Range): number => (done.length === 0 ? 0 : round1(done.filter((i) => isUnplanned(i, r)).length / done.length));
const p = (done: WorkItem[], pct: number): number | null => {
  const v = percentile(done.map(cycleDays).filter((x): x is number => x != null), pct);
  return v == null ? null : round1(v);
};
const breakdownOf = (done: WorkItem[]): Breakdown => {
  const b = { feature: 0, bug: 0, chore: 0 };
  for (const i of done) b[i.workType]++;
  return b;
};
const pctChange = (now: number, before: number): number | null => (before === 0 ? null : Math.round(((now - before) / before) * 100));

export function totals(devs: ReportMember[], items: WorkItem[], r: Range, holidays: ReadonlySet<string>): { t: ReportTotals; done: WorkItem[] } {
  const done = dedupe(devs.flatMap((m) => completedBy(items, m.login, r)));
  const alloc = mergeAllocations(devs.map((m) => allocate(items, m.login, r, { holidays, availabilityPct: m.availabilityPct })));
  const waits = dedupe(devs.flatMap((m) => reviewsBy(items, m.login, r))).flatMap((i) => (i.firstReviewAt ? [(Date.parse(i.firstReviewAt) - Date.parse(i.createdAt)) / 3_600_000] : []));
  const hours = percentile(waits, 50);
  return { t: { utilizationPct: utilizationOf(alloc), throughput: done.length, cycleP50: p(done, 50), cycleP85: p(done, 85), unplannedShare: share(done, r), reviewHours: hours == null ? null : round1(hours) }, done };
}

export function buildReport(teamName: string, members: ReportMember[], items: WorkItem[], range: Range, holidays: ReadonlySet<string>, summaryOnly: boolean, extras: ReportExtras = {}): Base {
  const devs = members.filter((m) => !isBot(m.login));
  const optsFor = (m: ReportMember): MetricOpts => ({ holidays, availabilityPct: m.availabilityPct });
  const mine = new Map(devs.map((m) => [m.login, items.filter((i) => i.author === m.login || i.assignees.includes(m.login) || i.events.some((e) => e.actor === m.login))]));
  const of = (m: ReportMember): WorkItem[] => mine.get(m.login) ?? [];
  const weeks = weekStarts(range.from, range.to).map((w) => {
    const r: Range = { from: w < range.from ? range.from : w, to: addWeeks(w, 1) > range.to ? range.to : addWeeks(w, 1) };
    const done = dedupe(devs.flatMap((m) => completedBy(of(m), m.login, r)));
    const alloc = mergeAllocations(devs.map((m) => allocate(of(m), m.login, r, optsFor(m))));
    return { weekStart: isoDate(w), utilizationPct: utilizationOf(alloc), throughput: done.length, cycleP50: p(done, 50), unplannedShare: share(done, r), breakdown: breakdownOf(done) };
  });
  const { t, done } = totals(devs, items, range, holidays);
  const perDev = devs.map((m) => roundAllocation(allocate(of(m), m.login, range, optsFor(m))));
  const allocation = mergeAllocations(perDev);
  const breakdown = breakdownOf(done);
  const prev = extras.previous ? totals(devs, items, extras.previous, holidays).t : null;

  const byInit = new Map<string, ReportInitiative>();
  for (const i of done) {
    const init = initiativeOf(i);
    const id = initiativeId(init);
    const cur = byInit.get(id) ?? { key: init.key, kind: init.kind, shipped: 0, breakdown: { feature: 0, bug: 0, chore: 0 }, days: 0 };
    cur.shipped++;
    cur.breakdown[i.workType]++;
    byInit.set(id, cur);
  }
  for (const a of allocation.byInitiative) {
    const cur = byInit.get(initiativeId(a));
    if (cur) cur.days = a.days;
    else byInit.set(initiativeId(a), { key: a.key, kind: a.kind, shipped: 0, breakdown: { feature: 0, bug: 0, chore: 0 }, days: a.days });
  }
  const initiatives = [...byInit.values()].sort((a, b) => b.days - a.days || b.shipped - a.shipped);
  const outlook = extras.outlook ?? [];
  const risks = extras.risks ?? [];

  const headline = `${teamName} shipped ${done.length} items at ${t.utilizationPct}% utilization (${breakdown.feature} features, ${breakdown.bug} bugs, ${breakdown.chore} chores).`;
  const highlights: string[] = [];
  if (prev) {
    const d = pctChange(t.throughput, prev.throughput);
    highlights.push(d == null ? `Shipped ${t.throughput} items; the previous period had none to compare with.` : d === 0 ? `Shipped ${t.throughput} items, level with the previous period.` : `Shipped ${t.throughput} items, ${Math.abs(d)}% ${d > 0 ? 'more' : 'fewer'} than the previous period (${prev.throughput}).`);
  } else highlights.push(`Shipped ${t.throughput} items: ${breakdown.feature} features, ${breakdown.bug} bugs and ${breakdown.chore} chores.`);
  const tracked = allocation.byType.feature + allocation.byType.bug + allocation.byType.chore + allocation.byType.review;
  if (tracked > 0) {
    const pc = (n: number): number => Math.round((n / tracked) * 100);
    highlights.push(`Capacity went ${pc(allocation.byType.feature)}% to features, ${pc(allocation.byType.bug)}% to bugs, ${pc(allocation.byType.chore)}% to chores and ${pc(allocation.byType.review)}% to code review.`);
    const top = allocation.byInitiative.find((i) => i.kind !== 'repo');
    if (top) highlights.push(`The largest tracked initiative was ${top.key}, with ${pc(top.days)}% of developer time (${top.days} days).`);
    const untracked = allocation.byInitiative.filter((i) => i.kind === 'repo').reduce((a, i) => a + i.days, 0);
    if (pc(untracked) >= 40) highlights.push(`${pc(untracked)}% of developer time went to work with no milestone or epic, so it cannot be tied to a roadmap item.`);
  }
  if (t.cycleP50 != null) highlights.push(prev?.cycleP50 != null && prev.cycleP50 !== t.cycleP50 ? `Median time from opening a pull request to merging it was ${t.cycleP50} days, ${t.cycleP50 < prev.cycleP50 ? 'down' : 'up'} from ${prev.cycleP50}.` : `Median time from opening a pull request to merging it was ${t.cycleP50} days.`);
  if (t.unplannedShare >= 0.2) highlights.push(`${Math.round(t.unplannedShare * 100)}% of finished work was unplanned bug fixing.`);
  const slipping = outlook.filter((o) => o.status === 'late');
  for (const o of slipping.slice(0, 3)) highlights.push(o.dueOn && o.forecast ? `${o.key} is forecast for ${shortDate(o.forecast)} against a due date of ${shortDate(o.dueOn)}.` : `${o.key} is behind.`);
  if (outlook.length > 0 && slipping.length === 0) highlights.push(`All ${outlook.length} open initiatives are forecast inside their dates${outlook.some((o) => o.status === 'at-risk') ? ', though some have little margin' : ''}.`);

  return {
    team: teamName,
    from: isoDate(range.from),
    to: isoDate(new Date(range.to.getTime() - 1)),
    summary: { ...t, breakdown, headline },
    previous: prev && extras.previous ? { ...prev, from: isoDate(extras.previous.from), to: isoDate(new Date(extras.previous.to.getTime() - 1)) } : null,
    highlights,
    allocation,
    initiatives,
    outlook,
    risks,
    weeks,
    ...(summaryOnly ? {} : { individuals: devs.map((m, i) => ({ login: m.login, metrics: computeMetrics(of(m), m.login, range, optsFor(m)), allocation: perDev[i]! })) }),
  };
}
