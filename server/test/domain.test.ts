import { describe, expect, it } from 'vitest';
import { deriveWorkType } from '@dev-util/shared';
import { forecastFinish } from '../src/domain/forecast.js';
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
    expect(m.activeWeekdays).toBe(4);
    expect(m.utilizationPct).toBe(80);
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
    const sat = pr({ id: 's', events: [{ at: '2026-11-28T10:00:00Z', actor: 'z', type: 'authored' }], author: 'z', assignees: [] });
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

describe('forecastFinish', () => {
  const today = d('2026-12-02T00:00:00Z');
  const open = pr({ id: 'o', state: 'open', mergedAt: undefined });
  it('precedence: target field, milestone, forecast', () => {
    expect(forecastFinish({ ...open, targetDate: '2026-12-20', milestone: { title: 'm', dueOn: '2027-01-01' } }, { own: [], team: [] }, today).source).toBe('target-field');
    expect(forecastFinish({ ...open, milestone: { title: 'm', dueOn: '2027-01-01T00:00:00Z' } }, { own: [], team: [] }, today)).toMatchObject({ source: 'milestone', date: '2027-01-01' });
    expect(forecastFinish(open, { own: [1, 2, 3, 4, 5], team: [] }, today).source).toBe('forecast');
  });
  it('low confidence under 5 samples, P85 >= P50, team fallback, 3-working-day default', () => {
    const few = forecastFinish(open, { own: [1, 2], team: [] }, today);
    expect(few.confidence).toBe('low');
    const many = forecastFinish(open, { own: [1, 2, 3, 4, 5, 9], team: [] }, today);
    expect(many.confidence).toBe('medium');
    expect((many.p85 ?? '') >= many.date).toBe(true);
    expect(forecastFinish(open, { own: [], team: [2] }, today).date).toBe('2026-12-04');
    expect(forecastFinish(open, { own: [], team: [] }, today)).toMatchObject({ date: '2026-12-07', confidence: 'low' });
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

describe('samplesFor and open reconciliation', () => {
  it('excludes bot and non-team authors from team samples', async () => {
    const { samplesFor } = await import('../src/routes/weeks.js');
    const now = new Date('2026-12-02T00:00:00Z');
    const m = (id: string, author: string) => pr({ id, author, createdAt: '2026-11-20T00:00:00Z', mergedAt: '2026-11-22T00:00:00Z', closedAt: '2026-11-22T00:00:00Z', state: 'merged' });
    const s = samplesFor([m('a#1', 'ada'), m('a#2', 'dependabot[bot]'), m('a#3', 'outsider')], 'ada', now, new Set(['ada']));
    expect(s.team).toHaveLength(1);
    expect(s.own).toHaveLength(1);
  });
});
