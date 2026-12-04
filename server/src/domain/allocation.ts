import type { Allocation, AllocationType, InitiativeRef, WorkItem } from '@dev-util/shared';
import { initiativeId, initiativeOf } from './initiative.js';
import { DAY_MS, isoDate, isWeekday } from './weeks.js';

export type AllocRange = { from: Date; to: Date };
export type AllocOpts = { holidays?: ReadonlySet<string>; availabilityPct?: number };

/** A pull request counts as in flight from opening to merge, but never for more than this many days. */
export const SPAN_CAP_DAYS = 14;
const REVIEW_SHARE = 0.25;
const REVIEW_SHARE_MAX = 0.5;

type Span = { item: WorkItem; from: string; to: string };
type Touch = { item: WorkItem; day: string };
type Prepared = { spans: Span[]; closes: Touch[]; reviews: Touch[] };

const round1 = (n: number): number => Math.round(n * 10) / 10;

function prepare(items: WorkItem[], login: string): Prepared {
  const spans: Span[] = [];
  const closes: Touch[] = [];
  const reviews: Touch[] = [];
  for (const item of items) {
    if (item.kind === 'pr' && item.author === login) {
      const end = Date.parse(item.mergedAt ?? item.closedAt ?? item.updatedAt);
      const start = Math.max(Date.parse(item.createdAt), end - SPAN_CAP_DAYS * DAY_MS);
      if (Number.isFinite(end) && Number.isFinite(start)) spans.push({ item, from: isoDate(start), to: isoDate(end) });
    }
    for (const e of item.events) {
      if (e.actor !== login) continue;
      if (e.type === 'reviewed' && item.author !== login) reviews.push({ item, day: e.at.slice(0, 10) });
      else if (e.type === 'closed' && item.kind === 'issue') closes.push({ item, day: e.at.slice(0, 10) });
    }
  }
  return { spans, closes, reviews };
}

const uniq = (xs: WorkItem[]): WorkItem[] => [...new Map(xs.map((i) => [i.id, i])).values()];

function workOn(p: Prepared, day: string): { own: WorkItem[]; reviews: WorkItem[] } {
  return {
    own: uniq([...p.spans.filter((s) => s.from <= day && day <= s.to).map((s) => s.item), ...p.closes.filter((c) => c.day === day).map((c) => c.item)]),
    reviews: uniq(p.reviews.filter((r) => r.day === day).map((r) => r.item)),
  };
}

/** True when `login` had their own work in flight on `day` (YYYY-MM-DD). */
export function inFlightOn(items: WorkItem[], login: string, day: string): boolean {
  return workOn(prepare(items, login), day).own.length > 0;
}

export const emptyAllocation = (): Allocation => ({ availableDays: 0, trackedDays: 0, byType: { feature: 0, bug: 0, chore: 0, review: 0 }, byInitiative: [] });

/**
 * Attributes each working day in [from, to) to what the developer had in flight:
 * own pull requests between opening and merge, issues they closed, and reviews they gave.
 * A day with reviews and own work gives reviews a quarter-day each, up to half the day.
 */
export function allocate(items: WorkItem[], login: string, range: AllocRange, opts: AllocOpts = {}): Allocation {
  const p = prepare(items, login);
  const byType: Record<AllocationType, number> = { feature: 0, bug: 0, chore: 0, review: 0 };
  const byInit = new Map<string, InitiativeRef & { days: number }>();
  let weekdays = 0;
  let tracked = 0;
  const add = (item: WorkItem, days: number, type: AllocationType): void => {
    byType[type] += days;
    const init = initiativeOf(item);
    const id = initiativeId(init);
    const cur = byInit.get(id);
    if (cur) cur.days += days;
    else byInit.set(id, { key: init.key, kind: init.kind, days });
  };
  for (let t = range.from.getTime(); t < range.to.getTime(); t += DAY_MS) {
    const d = new Date(t);
    const day = isoDate(d);
    if (!isWeekday(d) || opts.holidays?.has(day)) continue;
    weekdays++;
    const { own, reviews } = workOn(p, day);
    if (own.length + reviews.length === 0) continue;
    tracked++;
    const reviewShare = reviews.length === 0 ? 0 : own.length === 0 ? 1 : Math.min(REVIEW_SHARE_MAX, REVIEW_SHARE * reviews.length);
    for (const i of own) add(i, (1 - reviewShare) / own.length, i.workType);
    for (const i of reviews) add(i, reviewShare / reviews.length, 'review');
  }
  // Activity cannot show part-days, so a part-time developer never counts for more than their available days.
  const available = (weekdays * (opts.availabilityPct ?? 100)) / 100;
  const scale = tracked > available && tracked > 0 ? available / tracked : 1;
  for (const k of Object.keys(byType) as AllocationType[]) byType[k] *= scale;
  return {
    availableDays: round1(available),
    trackedDays: tracked * scale,
    byType,
    byInitiative: [...byInit.values()].map((i) => ({ ...i, days: i.days * scale })).sort((a, b) => b.days - a.days),
  };
}

export function mergeAllocations(all: Allocation[]): Allocation {
  const out = emptyAllocation();
  const byInit = new Map<string, InitiativeRef & { days: number }>();
  for (const a of all) {
    out.availableDays += a.availableDays;
    out.trackedDays += a.trackedDays;
    for (const k of Object.keys(out.byType) as AllocationType[]) out.byType[k] += a.byType[k];
    for (const i of a.byInitiative) {
      const cur = byInit.get(initiativeId(i));
      if (cur) cur.days += i.days;
      else byInit.set(initiativeId(i), { ...i });
    }
  }
  out.byInitiative = [...byInit.values()].sort((a, b) => b.days - a.days);
  return roundAllocation(out);
}

export function roundAllocation(a: Allocation): Allocation {
  return {
    availableDays: round1(a.availableDays),
    trackedDays: round1(a.trackedDays),
    byType: { feature: round1(a.byType.feature), bug: round1(a.byType.bug), chore: round1(a.byType.chore), review: round1(a.byType.review) },
    byInitiative: a.byInitiative.map((i) => ({ ...i, days: round1(i.days) })),
  };
}

export const utilizationOf = (a: Allocation): number => (a.availableDays <= 0 ? 0 : Math.min(100, Math.round((a.trackedDays / a.availableDays) * 100)));
