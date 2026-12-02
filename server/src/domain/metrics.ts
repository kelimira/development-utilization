import type { Day, DayKind, Metrics, WorkItem } from '@dev-util/shared';
import { addDays, isoDate, isWeekday, weekdaysInRange, weekStart } from './weeks.js';

export type Range = { from: Date; to: Date };
export type MetricOpts = { holidays?: ReadonlySet<string>; availabilityPct?: number };

const ms = (s: string | undefined): number => (s ? Date.parse(s) : Number.NaN);
const inRange = (s: string | undefined, r: Range): boolean => {
  const t = ms(s);
  return t >= r.from.getTime() && t < r.to.getTime();
};

export const isBot = (login: string): boolean => /\[bot\]$/i.test(login);

export function completionAt(item: WorkItem): string | undefined {
  if (item.state === 'open') return undefined;
  return item.kind === 'pr' ? item.mergedAt : item.closedAt;
}

const involves = (item: WorkItem, login: string): boolean => item.author === login || item.assignees.includes(login);

export function openEntering(item: WorkItem, weekStartDate: Date): boolean {
  const w = weekStartDate.getTime();
  return (
    ms(item.createdAt) < w &&
    (item.closedAt == null || ms(item.closedAt) >= w) &&
    (item.mergedAt == null || ms(item.mergedAt) >= w)
  );
}

const hasEventBy = (item: WorkItem, login: string, r: Range): boolean =>
  item.events.some((e) => e.actor === login && inRange(e.at, r));

export function carryOver(items: WorkItem[], login: string, week: Date): WorkItem[] {
  const prev: Range = { from: addDays(week, -7), to: week };
  return items.filter(
    (i) => involves(i, login) && (openEntering(i, prev.from) || hasEventBy(i, login, prev)) && openEntering(i, week),
  );
}

export function completedBy(items: WorkItem[], login: string, r: Range): WorkItem[] {
  return items.filter((i) => involves(i, login) && inRange(completionAt(i), r));
}

export function reviewsBy(items: WorkItem[], login: string, r: Range): WorkItem[] {
  return items.filter((i) => i.kind === 'pr' && i.author !== login && i.events.some((e) => e.type === 'reviewed' && e.actor === login && inRange(e.at, r)));
}

export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))] ?? null;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

export function cycleDays(item: WorkItem): number | null {
  const end = ms(item.mergedAt);
  const start = ms(item.createdAt);
  return item.kind === 'pr' && Number.isFinite(end) && Number.isFinite(start) ? Math.max(0, (end - start) / 86_400_000) : null;
}

/** A bug opened and finished within the same Monday-week. */
export function isUnplanned(item: WorkItem, r: Range): boolean {
  const done = completionAt(item) ?? item.closedAt;
  return item.workType === 'bug' && ms(item.createdAt) >= r.from.getTime() && inRange(done, r) && weekStart(new Date(item.createdAt)).getTime() === weekStart(new Date(done as string)).getTime();
}

function focusScore(items: WorkItem[]): number {
  if (items.length === 0) return 0;
  const byRepo = new Map<string, number>();
  for (const i of items) byRepo.set(i.repo, (byRepo.get(i.repo) ?? 0) + 1);
  if (byRepo.size === 1) return 1;
  let h = 0;
  for (const c of byRepo.values()) {
    const p = c / items.length;
    h -= p * Math.log(p);
  }
  return round1(1 - h / Math.log(byRepo.size));
}

export function activeDays(items: WorkItem[], login: string, r: Range): { weekdays: Set<string>; weekend: boolean } {
  const weekdays = new Set<string>();
  let weekend = false;
  for (const i of items) {
    for (const e of i.events) {
      if (e.actor !== login || !inRange(e.at, r)) continue;
      const d = new Date(e.at);
      if (isWeekday(d)) weekdays.add(isoDate(d));
      else weekend = true;
    }
  }
  return { weekdays, weekend };
}

export function computeMetrics(items: WorkItem[], login: string, range: Range, opts: MetricOpts = {}): Metrics {
  const done = completedBy(items, login, range);
  const reviewed = reviewsBy(items, login, range);
  const cycles = done.map(cycleDays).filter((x): x is number => x != null);
  const firstReviews = reviewed.flatMap((i) => {
    const at = i.events.filter((e) => e.type === 'reviewed' && e.actor === login).map((e) => ms(e.at)).sort((a, b) => a - b)[0];
    return at == null ? [] : [(at - ms(i.createdAt)) / 3_600_000];
  });
  const { weekdays } = activeDays(items, login, range);
  const effective = (weekdaysInRange(range.from, range.to, opts.holidays) * (opts.availabilityPct ?? 100)) / 100;
  const utilizationPct = effective === 0 ? 0 : Math.min(100, Math.round((weekdays.size / effective) * 100));
  const unplanned = done.filter((i) => isUnplanned(i, range)).length;
  return {
    throughput: done.length,
    cycleP50: roundOrNull(percentile(cycles, 50)),
    cycleP85: roundOrNull(percentile(cycles, 85)),
    reviewLoad: reviewed.length,
    timeToFirstReviewHours: roundOrNull(percentile(firstReviews, 50)),
    focusScore: focusScore(done),
    carryOver: carryOver(items, login, range.from).length,
    unplannedShare: done.length === 0 ? 0 : round1(unplanned / done.length),
    activeWeekdays: weekdays.size,
    utilizationPct,
  };
}

const roundOrNull = (n: number | null): number | null => (n == null ? null : round1(n));

const PRECEDENCE: DayKind[] = ['ship', 'review', 'build'];

export function buildFingerprint(items: WorkItem[], login: string, week: Date): Day[] {
  return Array.from({ length: 5 }, (_, i) => {
    const day = addDays(week, i);
    const r: Range = { from: day, to: addDays(day, 1) };
    const counts = { ship: 0, review: 0, build: 0 };
    for (const item of items) {
      for (const e of item.events) {
        if (e.actor !== login || !inRange(e.at, r)) continue;
        if (e.type === 'merged' || e.type === 'closed') counts.ship++;
        else if (e.type === 'reviewed') counts.review++;
        else counts.build++;
      }
    }
    const kind = PRECEDENCE.find((k) => counts[k as 'ship' | 'review' | 'build'] > 0) ?? 'idle';
    return { day: isoDate(day), kind, counts };
  });
}
