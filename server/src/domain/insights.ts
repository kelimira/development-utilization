import type { Severity, Signal, WorkItem } from '@dev-util/shared';
import { activeDays, completedBy, isUnplanned, reviewsBy } from './metrics.js';
import type { Range } from './metrics.js';
import type { MemberPlan } from './team.js';
import { addWeeks, DAY_MS, weekdaysInRange } from './weeks.js';

export const THRESHOLDS = {
  reviewWaitDays: 2,
  reviewWaitHighDays: 5,
  staleDays: 14,
  staleHighDays: 30,
  overloadWeeks: 3,
  reviewShare: 0.5,
  reviewMin: 6,
  weekendWeeks: 2,
  unplannedShare: 0.3,
  unplannedMin: 4,
} as const;

const RANK: Record<Severity, number> = { high: 0, medium: 1, low: 2 };
const ref = (i: WorkItem): string => `${i.repo}#${i.number}`;
const itemOf = (i: WorkItem): NonNullable<Signal['item']> => ({ ref: ref(i), title: i.title, url: i.url });
const short = (iso: string): string => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const perWeek = (n: number): string => `about ${n} ${n === 1 ? 'item' : 'items'} a week`;
const ITEM_PRIORITY: Signal['kind'][] = ['late', 'review-wait', 'stale', 'at-risk'];
const ordinal = (n: number): string => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;

export { short as shortDate };

/** Signals about open work as of `now`: things a manager can still act on. */
export function liveSignals(plans: MemberPlan[], now: Date): Signal[] {
  const out: Signal[] = [];
  for (const m of plans) {
    for (const { item, expectedFinish: f } of m.plan) {
      const found: Signal[] = [];
      const reviewed = item.firstReviewAt != null || item.events.some((e) => e.type === 'reviewed');
      if (item.kind === 'pr' && !item.draft && !reviewed) {
        const waited = weekdaysInRange(new Date(item.createdAt), now);
        if (waited >= THRESHOLDS.reviewWaitDays)
          found.push({
            id: `review-wait:${item.id}`, kind: 'review-wait', severity: waited >= THRESHOLDS.reviewWaitHighDays ? 'high' : 'medium', login: m.login, item: itemOf(item),
            title: `Pull request has waited ${waited} working days for a first review`,
            detail: `Opened by ${m.login} on ${short(item.createdAt)}. Nobody has reviewed it yet.`,
          });
      }
      const idle = Math.floor((now.getTime() - Date.parse(item.updatedAt)) / DAY_MS);
      if (idle >= THRESHOLDS.staleDays)
        found.push({
          id: `stale:${m.login}:${item.id}`, kind: 'stale', severity: idle >= THRESHOLDS.staleHighDays ? 'high' : 'medium', login: m.login, item: itemOf(item),
          title: `No activity for ${idle} days on work assigned to ${m.login}`,
          detail: `Last updated ${short(item.updatedAt)}. Still open and ${ordinal(f.queuePosition)} in the queue. Close it, hand it over or re-plan it.`,
        });
      if (f.due && (f.status === 'late' || f.status === 'at-risk')) {
        const what = f.due.source === 'milestone' && item.milestone ? `the ${item.milestone.title} milestone` : 'its target date';
        const overdue = f.due.date < now.toISOString().slice(0, 10);
        found.push({
          id: `${f.status}:${m.login}:${item.id}`, kind: f.status, severity: f.status === 'late' ? 'high' : 'medium', login: m.login, item: itemOf(item),
          title: overdue ? `Overdue: ${what} was ${short(f.due.date)}` : f.status === 'late' ? `Forecast to miss ${what} (due ${short(f.due.date)})` : `Could miss ${what} (due ${short(f.due.date)})`,
          detail: `${ordinal(f.queuePosition)} in ${m.login}'s queue at ${perWeek(f.pacePerWeek)}. Likely done ${short(f.date)}, ${short(f.p85)} if the week goes slowly.`,
        });
      }
      // One line per item: the most consequential reason wins.
      const best = ITEM_PRIORITY.map((kind) => found.find((x) => x.kind === kind)).find(Boolean);
      if (best) out.push(best);
    }
    if (m.plan.length >= 3 && m.load.weeksOfWork >= THRESHOLDS.overloadWeeks)
      out.push({
        id: `overloaded:${m.login}`, kind: 'overloaded', severity: 'medium', login: m.login,
        title: `${m.login} has about ${m.load.weeksOfWork} weeks of work queued`,
        detail: `${m.load.queued} open items, and ${m.login} finishes ${perWeek(m.load.pacePerWeek)}. Anything new lands behind that.`,
      });
  }
  return out;
}

/** Signals about the week in `range`. `availability` maps login to its percentage. */
export function weekSignals(items: WorkItem[], logins: string[], range: Range, availability: ReadonlyMap<string, number>): Signal[] {
  const out: Signal[] = [];
  const done = new Map<string, WorkItem>();
  const reviewCounts = new Map<string, number>();
  for (const login of logins) {
    const mine = completedBy(items, login, range);
    for (const i of mine) done.set(i.id, i);
    const reviews = reviewsBy(items, login, range).length;
    reviewCounts.set(login, reviews);
    const touched = items.some((i) => i.events.some((e) => e.actor === login && Date.parse(e.at) >= range.from.getTime() && Date.parse(e.at) < range.to.getTime()));
    if (!touched && mine.length === 0 && (availability.get(login) ?? 100) >= 50)
      out.push({
        id: `quiet:${login}`, kind: 'quiet', severity: 'low', login,
        title: `${login} shows no GitHub activity for the week`,
        detail: 'No pull requests, reviews or closed issues. Usually leave, on-call or work that happens outside GitHub.',
      });
    let weekends = 0;
    for (let k = 0; k < 4; k++) if (activeDays(items, login, { from: addWeeks(range.from, -k), to: addWeeks(range.to, -k) }).weekend) weekends++;
    if (weekends >= THRESHOLDS.weekendWeeks)
      out.push({
        id: `weekend:${login}`, kind: 'weekend', severity: 'low', login,
        title: `${login} worked weekends in ${weekends} of the last 4 weeks`,
        detail: 'Repeated weekend activity is an early sign of overload.',
      });
  }
  const totalReviews = [...reviewCounts.values()].reduce((a, b) => a + b, 0);
  const top = [...reviewCounts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (top && logins.length >= 3 && totalReviews >= THRESHOLDS.reviewMin && top[1] / totalReviews >= THRESHOLDS.reviewShare)
    out.push({
      id: `review-concentration:${top[0]}`, kind: 'review-concentration', severity: 'low', login: top[0],
      title: `${top[0]} gave ${top[1]} of the team's ${totalReviews} reviews`,
      detail: 'Reviews depend on one person. That slows merges when they are busy or away.',
    });
  const all = [...done.values()];
  const unplanned = all.filter((i) => isUnplanned(i, range)).length;
  if (all.length >= THRESHOLDS.unplannedMin && unplanned / all.length >= THRESHOLDS.unplannedShare)
    out.push({
      id: 'unplanned', kind: 'unplanned', severity: 'medium',
      title: `${Math.round((unplanned / all.length) * 100)}% of finished work was unplanned bug fixing`,
      detail: `${unplanned} of ${all.length} finished items were bugs opened and closed inside the week.`,
    });
  return out;
}

export const sortSignals = (s: Signal[]): Signal[] => [...s].sort((a, b) => RANK[a.severity] - RANK[b.severity] || a.id.localeCompare(b.id));
