import { describe, expect, it } from 'vitest';
import { deriveWorkType } from '@dev-util/shared';
import { allocate } from '../src/domain/allocation.js';
import { forecastQueue, paceFor } from '../src/domain/forecast.js';
import { liveSignals, weekSignals } from '../src/domain/insights.js';
import { teamPlans } from '../src/domain/team.js';
import { buildFingerprint, carryOver, computeMetrics, isUnplanned, openEntering, percentile } from '../src/domain/metrics.js';
import { buildPlan, lastWeekItems } from '../src/domain/plan.js';
import { addWorkingDays, weekdaysInRange, weekStart } from '../src/domain/weeks.js';
import { pr } from './helpers.js';

const W = new Date('2026-11-30T00:00:00Z');
const P = new Date('2026-11-23T00:00:00Z');
const d = (s: string): Date => new Date(s);

describe('weeks', () => {
  it('weekStart maps Sunday 23:59 to the prior Monday and Monday 00:00 to itself', () => {
    expect(weekStart(d('2026-11-29T23:59:59Z')).toISOString()).toBe('2026-11-23T00:00:00.000Z');
    expect(weekStart(d('2026-11-30T00:00:00Z')).toISOString()).toBe('2026-11-30T00:00:00.000Z');
  });
  it('weekdaysInRange honors holidays and addWorkingDays skips weekends', () => {
    expect(weekdaysInRange(P, W)).toBe(5);
    expect(weekdaysInRange(P, W, new Set(['2026-11-26']))).toBe(4);
    expect(addWorkingDays(d('2026-11-27T00:00:00Z'), 1).toISOString()).toBe('2026-11-30T00:00:00.000Z');
  });
});

describe('deriveWorkType', () => {
  it.each([
    [['Bug'], 'x', 'bug'],
    [[], 'fix: crash', 'bug'],
    [['dependencies'], 'x', 'chore'],
    [[], 'ci: cache', 'chore'],
    [[], 'Add thing', 'feature'],
  ])('%j %s => %s', (labels, title, want) => expect(deriveWorkType(labels, title)).toBe(want));
});

describe('point-in-time rules', () => {
  it('openEntering on boundary timestamps', () => {
    const open = pr({ id: 'a', createdAt: '2026-11-29T23:59:59Z', state: 'open', mergedAt: undefined, events: [] });
    expect(openEntering(open, W)).toBe(true);
    expect(openEntering({ ...open, createdAt: '2026-11-30T00:00:00Z' }, W)).toBe(false);
    expect(openEntering({ ...open, mergedAt: '2026-11-30T00:00:00Z' }, W)).toBe(true);
    expect(openEntering({ ...open, closedAt: '2026-11-29T23:59:59Z' }, W)).toBe(false);
  });
  it('carryOver: open at W with an event in W-1', () => {
    const still = pr({ id: 'c', state: 'open', mergedAt: undefined, createdAt: '2026-11-10T00:00:00Z' });
    const done = pr({ id: 'd' });
    expect(carryOver([still, done], 'a', W).map((i) => i.id)).toEqual(['c']);
  });
  it('isUnplanned only for bugs created and finished in the week', () => {
    const r = { from: P, to: W };
    const bug = pr({ id: 'b', workType: 'bug' });
    expect(isUnplanned(bug, r)).toBe(true);
    expect(isUnplanned({ ...bug, workType: 'feature' }, r)).toBe(false);
    expect(isUnplanned({ ...bug, createdAt: '2026-11-20T00:00:00Z' }, r)).toBe(false);
  });
});

describe('computeMetrics', () => {
  const items = [
    pr({ id: '1', createdAt: '2026-11-23T10:00:00Z', mergedAt: '2026-11-24T10:00:00Z' }),
    pr({
      id: '2', workType: 'bug', repo: 'o/other', createdAt: '2026-11-25T10:00:00Z', mergedAt: '2026-11-27T10:00:00Z',
      events: [{ at: '2026-11-25T10:00:00Z', actor: 'a', type: 'authored' }, { at: '2026-11-27T10:00:00Z', actor: 'a', type: 'merged' }],
    }),
    pr({
      id: '3', author: 'b', assignees: ['b'], createdAt: '2026-11-24T08:00:00Z', mergedAt: '2026-11-28T10:00:00Z',
      events: [{ at: '2026-11-24T08:00:00Z', actor: 'b', type: 'authored' }, { at: '2026-11-24T12:00:00Z', actor: 'a', type: 'reviewed' }, { at: '2026-11-28T10:00:00Z', actor: 'a', type: 'authored' }],
    }),
  ];
  const m = computeMetrics(items, 'a', { from: P, to: W });
  it('produces exact flow numbers', () => {
    expect(m.throughput).toBe(2);
    expect(m.cycleP50).toBe(1);
    expect(m.cycleP85).toBe(2);
    expect(m.reviewLoad).toBe(1);
    expect(m.timeToFirstReviewHours).toBe(4);
    expect(m.unplannedShare).toBe(0.5);
    expect(m.focusScore).toBe(0);
    // Mon-Tue on item 1, Wed-Fri on item 2: every weekday has a pull request in flight.
    expect(m.activeWeekdays).toBe(5);
    expect(m.utilizationPct).toBe(100);
  });
  it('has no loc or commit metric', () => {
    expect(Object.keys(m).join(',')).not.toMatch(/loc|commit/i);
  });
  it('applies availability and holidays; zero effective days gives 0', () => {
    expect(computeMetrics(items, 'a', { from: P, to: W }, { availabilityPct: 50 }).utilizationPct).toBe(100);
    const all = new Set(['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27']);
    const z = computeMetrics(items, 'a', { from: P, to: W }, { holidays: all });
    expect(z.utilizationPct).toBe(0);
    expect(Number.isNaN(z.utilizationPct)).toBe(false);
  });
  it('excludes weekend events from utilization', () => {
    const sat = pr({ id: 's', createdAt: '2026-11-28T09:00:00Z', mergedAt: '2026-11-28T10:00:00Z', events: [{ at: '2026-11-28T10:00:00Z', actor: 'z', type: 'authored' }], author: 'z', assignees: [] });
    expect(computeMetrics([sat], 'z', { from: P, to: W }).activeWeekdays).toBe(0);
  });
  it('empty data gives zeros', () => {
    const e = computeMetrics([], 'nobody', { from: P, to: W });
    expect(e).toMatchObject({ throughput: 0, cycleP50: null, utilizationPct: 0, focusScore: 0 });
  });
  it('percentile handles empty and small arrays', () => {
    expect(percentile([], 50)).toBeNull();
    expect(percentile([5], 85)).toBe(5);
  });
});

describe('fingerprint', () => {
  it('uses precedence ship > review > build > idle with exact counts', () => {
    const items = [
      pr({
        id: 'f',
        events: [
          { at: '2026-11-23T09:00:00Z', actor: 'a', type: 'authored' },
          { at: '2026-11-24T09:00:00Z', actor: 'a', type: 'reviewed' },
          { at: '2026-11-25T09:00:00Z', actor: 'a', type: 'reviewed' },
          { at: '2026-11-25T10:00:00Z', actor: 'a', type: 'merged' },
          { at: '2026-11-28T10:00:00Z', actor: 'a', type: 'merged' },
        ],
      }),
    ];
    const fp = buildFingerprint(items, 'a', P);
    expect(fp.map((x) => x.kind)).toEqual(['build', 'review', 'ship', 'idle', 'idle']);
    expect(fp[2]?.counts).toEqual({ ship: 1, review: 1, build: 0 });
  });
});

describe('plan', () => {
  const open = (id: string, over = {}) => pr({ id, state: 'open', mergedAt: undefined, events: [], ...over });
  it('orders in-progress, then priority, then age; keeps items untouched for 8 weeks', () => {
    const plan = buildPlan(
      [
        open('old', { createdAt: '2026-10-01T00:00:00Z' }),
        open('p0', { labels: ['P0'], createdAt: '2026-11-20T00:00:00Z' }),
        open('wip', { projectStatus: 'in_progress', createdAt: '2026-11-25T00:00:00Z' }),
        open('other', { author: 'zed', assignees: ['zed'] }),
      ],
      'a',
      W,
    );
    expect(plan.map((i) => i.id)).toEqual(['wip', 'p0', 'old']);
  });
  it('includes drafts and reassigned issues only for the current assignee', () => {
    const issue = open('i', { kind: 'issue', author: 'z', assignees: ['a'] });
    const moved = open('m', { kind: 'issue', author: 'z', assignees: ['b'] });
    const draft = open('dr', { draft: true });
    expect(buildPlan([issue, moved, draft], 'a', W).map((i) => i.id).sort()).toEqual(['dr', 'i']);
  });
  it('does not double count reviews as throughput and respects the Sunday/Monday boundary', () => {
    const r = { from: P, to: W };
    const sun = pr({ id: 'sun', mergedAt: '2026-11-29T23:59:00Z' });
    const mon = pr({ id: 'mon', mergedAt: '2026-11-30T00:00:00Z' });
    const lw = lastWeekItems([sun, mon], 'a', r);
    expect(lw.completed.map((i) => i.id)).toEqual(['sun']);
    const rev = pr({ id: 'rv', author: 'b', assignees: ['b'], events: [{ at: '2026-11-24T12:00:00Z', actor: 'a', type: 'reviewed' }] });
    const both = lastWeekItems([rev], 'a', r);
    expect(both.reviews).toHaveLength(1);
    expect(both.completed).toHaveLength(0);
  });
});

describe('forecastQueue', () => {
  const today = d('2026-12-02T00:00:00Z');
  const open = (id: string, over = {}) => pr({ id, state: 'open', mergedAt: undefined, ...over });
  it('pace: team average and low confidence under 3 finished items, own average otherwise', () => {
    expect(paceFor([0, 1, 0, 0, 0, 0, 0, 1], 2)).toMatchObject({ perWeek: 2, confidence: 'low' });
    expect(paceFor([2, 2, 2, 2, 2, 2, 2, 2], 9)).toMatchObject({ perWeek: 2, slowPerWeek: 2, confidence: 'high' });
    expect(paceFor([0, 0, 0, 0, 1, 1, 2, 2], 9).confidence).toBe('medium');
    expect(paceFor([], 0).perWeek).toBeGreaterThan(0);
  });
  it('pushes each queued item out by one more item of time, skipping weekends', () => {
    const f = forecastQueue([open('a'), open('b'), open('c')], { perWeek: 2.5, slowPerWeek: 1.25, confidence: 'high' }, today);
    expect(f.map((x) => x.date)).toEqual(['2026-12-04', '2026-12-08', '2026-12-10']);
    expect(f.map((x) => x.queuePosition)).toEqual([1, 2, 3]);
    expect(f.every((x) => x.p85 >= x.date)).toBe(true);
    expect(f[0]?.status).toBe('no-due-date');
  });
  it('compares the forecast with the target date, then the milestone', () => {
    const pace = { perWeek: 5, slowPerWeek: 1, confidence: 'high' as const };
    const [ok, risk, late, overdue] = forecastQueue(
      [
        open('ok', { targetDate: '2026-12-31', milestone: { title: 'm', dueOn: '2026-12-01' } }),
        open('risk', { milestone: { title: 'm', dueOn: '2026-12-05T00:00:00Z' } }),
        open('late', { targetDate: '2026-12-04' }),
        open('over', { targetDate: '2026-11-30' }),
      ],
      pace,
      today,
    );
    expect(ok).toMatchObject({ status: 'on-track', due: { source: 'target-field', date: '2026-12-31' } });
    expect(risk).toMatchObject({ status: 'at-risk', due: { source: 'milestone', date: '2026-12-05' } });
    expect(late?.status).toBe('late');
    expect(overdue?.status).toBe('late');
  });
});

describe('allocation', () => {
  const r = { from: P, to: W };
  it('splits a day across work in flight and gives reviews a quarter day', () => {
    const own = pr({ id: 'o', workType: 'bug', createdAt: '2026-11-23T09:00:00Z', mergedAt: '2026-11-23T17:00:00Z', milestone: { title: 'GA' } });
    const reviewed = pr({ id: 'r', author: 'b', assignees: ['b'], events: [{ at: '2026-11-23T12:00:00Z', actor: 'a', type: 'reviewed' }, { at: '2026-11-25T12:00:00Z', actor: 'a', type: 'reviewed' }] });
    const a = allocate([own, reviewed], 'a', r);
    expect(a.trackedDays).toBe(2);
    expect(a.availableDays).toBe(5);
    expect(a.byType).toEqual({ feature: 0, bug: 0.75, chore: 0, review: 1.25 });
    expect(a.byInitiative[0]).toMatchObject({ key: 'o/r', kind: 'repo', days: 1.25 });
    expect(a.byInitiative[1]).toMatchObject({ key: 'GA', kind: 'milestone', days: 0.75 });
  });
  it('caps a long-lived pull request and never credits a part-timer beyond their days', () => {
    const long = pr({ id: 'l', createdAt: '2026-09-01T09:00:00Z', mergedAt: '2026-11-27T17:00:00Z' });
    expect(allocate([long], 'a', { from: new Date('2026-11-02T00:00:00Z'), to: W }).trackedDays).toBe(11);
    const half = allocate([long], 'a', r, { availabilityPct: 50 });
    expect(half).toMatchObject({ availableDays: 2.5, trackedDays: 2.5 });
    expect(half.byType.feature).toBe(2.5);
  });
});

describe('signals', () => {
  const now = d('2026-12-02T12:00:00Z');
  const history = Array.from({ length: 8 }, (_, k) => pr({ id: `h${k}`, createdAt: '2026-11-10T10:00:00Z', mergedAt: '2026-11-11T10:00:00Z' }));
  const open = (id: string, over = {}) => pr({ id, state: 'open', mergedAt: undefined, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', firstReviewAt: '2026-12-01T12:00:00Z', events: [], ...over });
  it('flags unreviewed pull requests, stale work and dated work that will slip, one line per item', () => {
    const items = [
      ...history,
      open('waiting', { createdAt: '2026-11-25T10:00:00Z', firstReviewAt: undefined }),
      open('stale', { updatedAt: '2026-11-01T10:00:00Z' }),
      open('slip', { targetDate: '2026-12-03', updatedAt: '2026-11-01T10:00:00Z' }),
      open('fine'),
      open('draft', { draft: true, firstReviewAt: undefined, createdAt: '2026-11-20T10:00:00Z' }),
    ];
    const got = liveSignals(teamPlans(items, ['a'], now), now);
    const kind = (id: string) => got.filter((x) => x.item?.ref === 'o/r#1' && x.id.endsWith(id)).map((x) => x.kind);
    expect(kind(':waiting')).toEqual(['review-wait']);
    expect(kind(':stale')).toEqual(['stale']);
    expect(kind(':slip')).toEqual(['late']);
    expect(kind(':fine')).toEqual([]);
    expect(kind(':draft')).toEqual([]);
    expect(got.find((x) => x.kind === 'overloaded')?.login).toBe('a');
  });
  it('flags a quiet week, review concentration and a high share of unplanned bugs', () => {
    const r = { from: P, to: W };
    const all = new Map([['a', 100], ['b', 100], ['c', 100]]);
    const rev = (id: string) => pr({ id, author: 'b', assignees: ['b'], workType: 'bug', events: [{ at: '2026-11-24T08:00:00Z', actor: 'b', type: 'authored' }, { at: '2026-11-24T12:00:00Z', actor: 'a', type: 'reviewed' }, { at: '2026-11-24T10:00:00Z', actor: 'b', type: 'merged' }] });
    const got = weekSignals(['1', '2', '3', '4', '5', '6'].map(rev), ['a', 'b', 'c'], r, all).map((x) => `${x.kind}:${x.login ?? ''}`);
    expect(got).toEqual(expect.arrayContaining(['quiet:c', 'review-concentration:a', 'unplanned:']));
    expect(got).not.toContain('quiet:a');
  });
});

describe('remediation', () => {
  it('lastWeekItems uses point-in-time openness', () => {
    const r = { from: P, to: W };
    const evt = [{ at: '2026-11-24T10:00:00Z', actor: 'a', type: 'authored' as const }];
    const closedUnmerged = pr({ id: 'x#1', state: 'closed', mergedAt: undefined as never, closedAt: '2026-11-25T10:00:00Z', events: evt });
    const laterDone = pr({ id: 'x#2', state: 'merged', mergedAt: '2026-12-03T10:00:00Z', events: evt });
    const got = lastWeekItems([closedUnmerged, laterDone], 'a', r).inProgress.map((i) => i.id);
    expect(got).toEqual(['x#2']);
  });
  it('isUnplanned requires creation and completion in the same week', () => {
    const bug = pr({ id: 'b#1', workType: 'bug', createdAt: '2026-11-17T10:00:00Z', mergedAt: '2026-12-01T10:00:00Z' });
    expect(isUnplanned(bug, { from: new Date('2026-11-16T00:00:00Z'), to: new Date('2026-12-07T00:00:00Z') })).toBe(false);
    expect(isUnplanned({ ...bug, mergedAt: '2026-11-19T10:00:00Z' }, { from: new Date('2026-11-16T00:00:00Z'), to: new Date('2026-12-07T00:00:00Z') })).toBe(true);
  });
});
