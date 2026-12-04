import { describe, expect, it } from 'vitest';
import { buildReport } from '../src/domain/report.js';
import { buildRoadmap } from '../src/domain/roadmap.js';
import { teamPlans } from '../src/domain/team.js';
import { pr } from './helpers.js';

const R = { from: new Date('2026-11-23T00:00:00Z'), to: new Date('2026-12-07T00:00:00Z') };
const members = [{ login: 'a', availabilityPct: 100 }, { login: 'b', availabilityPct: 100 }, { login: 'ci[bot]', availabilityPct: 100 }];
const items = [
  pr({ id: '1' }),
  pr({ id: '2', workType: 'bug', createdAt: '2026-11-24T08:00:00Z', mergedAt: '2026-11-25T08:00:00Z', assignees: ['a', 'b'], events: [{ at: '2026-11-25T08:00:00Z', actor: 'a', type: 'merged' }] }),
  pr({ id: '3', workType: 'chore', author: 'b', assignees: ['b'], createdAt: '2026-12-01T08:00:00Z', mergedAt: '2026-12-02T08:00:00Z', events: [{ at: '2026-12-02T08:00:00Z', actor: 'b', type: 'merged' }] }),
];

describe('buildReport', () => {
  it('defaults to an executive summary without individuals and dedupes multi-assignee items', () => {
    const r = buildReport('Core', members, items, R, new Set(), true);
    expect(r.individuals).toBeUndefined();
    expect(r.summary.throughput).toBe(3);
    expect(r.summary.breakdown).toEqual({ feature: 1, bug: 1, chore: 1 });
    expect(r.weeks.map((w) => w.weekStart)).toEqual(['2026-11-23', '2026-11-30']);
    expect(r.weeks[0]?.throughput).toBe(2);
    expect(r.summary.unplannedShare).toBe(0.3);
    expect(r.summary.headline).toContain('3 items');
    expect(r.weeks[0]?.breakdown).toEqual({ feature: 1, bug: 1, chore: 0 });
    expect(r.previous).toBeNull();
    expect(r.initiatives[0]).toMatchObject({ key: 'o/r', kind: 'repo', shipped: 3 });
    expect(r.allocation.trackedDays).toBeGreaterThan(0);
    expect(r.highlights[0]).toContain('Shipped 3 items');
  });
  it('compares with the previous period and carries outlook and risks through', () => {
    const before = pr({ id: '0', createdAt: '2026-11-10T10:00:00Z', mergedAt: '2026-11-11T10:00:00Z' });
    const outlook = [{ key: 'GA', kind: 'milestone' as const, dueOn: '2026-12-04', forecast: '2026-12-20', status: 'late' as const, done: 1, total: 3, slipDays: 16 }];
    const r = buildReport('Core', members, [...items, before], R, new Set(), true, { previous: { from: new Date('2026-11-09T00:00:00Z'), to: R.from }, outlook });
    expect(r.previous).toMatchObject({ throughput: 1, from: '2026-11-09', to: '2026-11-22' });
    expect(r.highlights[0]).toContain('200% more than the previous period (1)');
    expect(r.highlights.join(' ')).toContain('GA is forecast for Dec 20 against a due date of Dec 4');
  });
  it('adds individuals when requested and excludes bots', () => {
    const r = buildReport('Core', members, items, R, new Set(), false);
    expect(r.individuals?.map((i) => i.login)).toEqual(['a', 'b']);
  });
  it('empty team yields zeros', () => {
    const r = buildReport('Empty', [], [], R, new Set(), true);
    expect(r.summary).toMatchObject({ utilizationPct: 0, throughput: 0, cycleP50: null });
  });
});

describe('buildRoadmap', () => {
  const today = new Date('2026-12-02T00:00:00Z');
  const from = new Date('2026-11-02T00:00:00Z');
  const to = new Date('2027-02-24T00:00:00Z');
  const open = (id: string, over = {}) => pr({ id, state: 'open', mergedAt: undefined, events: [], ...over });
  // Nine finished items in the last eight weeks: about 1.1 a week, so each queued item adds roughly a week.
  const history = Array.from({ length: 8 }, (_, k) => pr({ id: `h${k}`, repo: 'o/hist', createdAt: `2026-10-${String(5 + k).padStart(2, '0')}T10:00:00Z`, mergedAt: `2026-10-${String(6 + k).padStart(2, '0')}T10:00:00Z` }));
  const items = [
    ...history,
    open('m1', { milestone: { title: 'GA', dueOn: '2026-12-04' }, createdAt: '2026-11-10T00:00:00Z' }),
    open('e1', { labels: ['epic:billing'], createdAt: '2026-11-20T00:00:00Z' }),
    open('r1', { repo: 'o/z', createdAt: '2026-11-21T00:00:00Z' }),
    open('u1', { labels: ['epic:orphan'], author: 'zed', assignees: [] }),
    pr({ id: 'd1', milestone: { title: 'Done', dueOn: '2026-12-01' } }),
    pr({ id: 'd0', milestone: { title: 'Old' }, createdAt: '2026-09-01T10:00:00Z', mergedAt: '2026-09-02T10:00:00Z' }),
  ];
  const rm = buildRoadmap(items, teamPlans(items, ['a'], today), from, to, 12, today);
  const g = (k: string) => rm.groups.find((x) => x.key === k);
  it('groups by milestone, then epic label, then repo, and drops initiatives finished before the window', () => {
    expect(rm.groups.map((x) => `${x.kind}:${x.key}`)).toEqual(['milestone:Done', 'milestone:GA', 'epic:billing', 'epic:orphan', 'repo:o/z']);
  });
  it('forecasts from the owner queue and reports slip against the due date', () => {
    expect(g('Done')).toMatchObject({ status: 'done', done: 1, total: 1, progressPct: 100 });
    expect(g('GA')).toMatchObject({ status: 'late', forecast: '2026-12-09', slipDays: 5, owners: ['a'], done: 0, total: 1 });
    expect(g('billing')).toMatchObject({ status: 'on-track', forecast: '2026-12-16', slipDays: null });
    expect(g('o/z')?.forecast).toBe('2026-12-22');
  });
  it('marks open work nobody on the team owns as unscheduled', () => {
    expect(g('orphan')).toMatchObject({ status: 'unscheduled', forecast: null });
    expect(g('orphan')?.items[0]).toMatchObject({ status: 'unscheduled', owner: null });
  });
  it('summarises the state in one sentence', () => {
    expect(rm.headline).toBe('1 initiative is forecast to miss its date, out of 3 open.');
    expect(buildRoadmap([], [], from, to, 12, today).headline).toContain('No open milestones or epics');
  });
});
