import { describe, expect, it } from 'vitest';
import { buildReport } from '../src/domain/report.js';
import { buildRoadmap } from '../src/domain/roadmap.js';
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
  const open = (id: string, over = {}) => pr({ id, state: 'open', mergedAt: undefined, events: [], ...over });
  const samples = () => ({ own: [1, 2, 3, 4, 5, 6], team: [] });
  const rm = buildRoadmap(
    [
      open('m1', { milestone: { title: 'GA', dueOn: '2026-12-04' }, createdAt: '2026-11-10T00:00:00Z' }),
      open('m2', { milestone: { title: 'GA', dueOn: '2026-12-04' }, targetDate: '2026-12-20' }),
      open('e1', { labels: ['epic:billing'] }),
      open('r1', { repo: 'o/z' }),
      pr({ id: 'd1', milestone: { title: 'Done', dueOn: '2026-12-01' } }),
    ],
    samples,
    today,
    new Date('2027-02-24T00:00:00Z'),
    12,
    today,
  );
  const g = (k: string) => rm.groups.find((x) => x.key === k);
  it('groups by milestone, then epic label, then repo', () => {
    expect(rm.groups.map((x) => `${x.kind}:${x.key}`).sort()).toEqual(['epic:billing', 'milestone:Done', 'milestone:GA', 'repo:o/z']);
  });
  it('derives statuses: done, at risk when finish passes the milestone, on track', () => {
    expect(g('Done')?.status).toBe('done');
    expect(g('GA')?.status).toBe('at-risk');
    expect(g('billing')?.status).toBe('on-track');
    expect(g('GA')?.start).toBe('2026-11-10');
  });
  it('marks open work with no date and too little history as unscheduled, and a bare target date as scheduled', () => {
    const few = () => ({ own: [1, 2], team: [] });
    const r = buildRoadmap([open('x')], few, today, today, 12, today);
    expect(r.groups[0]?.bars[0]).toMatchObject({ status: 'unscheduled' });
    const t = buildRoadmap([open('y', { targetDate: '2026-12-20' })], few, today, today, 12, today);
    expect(t.groups[0]?.bars[0]?.status).toBe('on-track');
  });
  it('flags at risk when the forecast passes the milestone due date', () => {
    const slow = () => ({ own: [9, 9, 9, 9, 9, 9], team: [] });
    const r = buildRoadmap([open('z', { milestone: { title: 'M', dueOn: '2026-12-04' } })], slow, today, today, 12, today);
    expect(r.groups[0]?.status).toBe('at-risk');
  });
});
