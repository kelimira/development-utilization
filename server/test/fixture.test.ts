import { afterEach, describe, expect, it } from 'vitest';
import type { App } from '../src/index.js';
import { H, login, mkApp } from './helpers.js';

let app: App;
afterEach(() => app.close());

describe('fixture mode', () => {
  it('boots with 2 teams, 8 developers, all work types, reviews, milestones and epics', async () => {
    app = await mkApp();
    const cookie = await login(app);
    const teams = (await app.inject({ url: '/api/teams', headers: { cookie } })).json();
    expect(teams).toHaveLength(2);
    expect(teams.flatMap((t: { members: unknown[] }) => t.members)).toHaveLength(8);
    const items = app.ctx.store.itemsFor(teams.flatMap((t: { members: { login: string }[] }) => t.members.map((m) => m.login)));
    expect(new Set(items.map((i) => i.workType))).toEqual(new Set(['feature', 'bug', 'chore']));
    expect(items.some((i) => i.milestone)).toBe(true);
    expect(items.some((i) => i.labels.some((l) => /^(epic|roadmap):/.test(l)))).toBe(true);
    expect(items.some((i) => i.events.some((e) => e.type === 'reviewed'))).toBe(true);
    const weeks = new Set(items.filter((i) => i.mergedAt).map((i) => i.mergedAt?.slice(0, 7)));
    expect(weeks.size).toBeGreaterThanOrEqual(3);
  });

  it('serves populated, non-stale week, report and roadmap views offline', async () => {
    app = await mkApp();
    const cookie = await login(app);
    const [team] = (await app.inject({ url: '/api/teams', headers: { cookie } })).json();
    const w = (await app.inject({ url: `/api/weeks?team=${team.id}`, headers: { cookie } })).json();
    expect(w.sync.stale).toBe(false);
    expect(w.weekStart).toBe('2026-11-30');
    expect(w.developers).toHaveLength(4);
    const dev = w.developers[0];
    expect(dev.lastWeek.metrics.throughput).toBeGreaterThan(0);
    expect(dev.fingerprint).toHaveLength(5);
    expect(dev.fingerprintHistory).toHaveLength(8);
    expect(dev.thisWeek.length).toBeGreaterThan(0);
    expect(dev.thisWeek.every((p: { expectedFinish: { status: string } }) => ['on-track', 'at-risk', 'late', 'no-due-date'].includes(p.expectedFinish.status))).toBe(true);
    expect(dev.thisWeek.map((p: { expectedFinish: { queuePosition: number } }) => p.expectedFinish.queuePosition)).toEqual(dev.thisWeek.map((_: unknown, i: number) => i + 1));
    expect(w.headline).toContain('Platform finished');
    expect(w.signals.length).toBeGreaterThan(0);
    expect(w.kpis.shipped.series).toHaveLength(9);
    expect(w.allocation.trackedDays).toBeGreaterThan(0);
    expect(dev.narrative).toMatch(/^Finished \d+ item/);
    const confidences = new Set(w.developers.flatMap((d: { thisWeek: { expectedFinish: { confidence: string } }[] }) => d.thisWeek.map((p) => p.expectedFinish.confidence)));
    expect(confidences.size).toBeGreaterThan(1);
    const r = (await app.inject({ url: `/api/reports?team=${team.id}&from=2026-09-14&to=2026-11-29`, headers: { cookie } })).json();
    expect(r.weeks.length).toBeGreaterThan(8);
    expect(r.individuals).toBeUndefined();
    expect(r.summary.breakdown.feature).toBeGreaterThan(0);
    const full = (await app.inject({ url: `/api/reports?team=${team.id}&from=2026-09-14&to=2026-11-29&summary=0`, headers: { cookie } })).json();
    expect(full.individuals).toHaveLength(4);
    const rm = (await app.inject({ url: `/api/roadmap?team=${team.id}`, headers: { cookie } })).json();
    expect(rm.groups.length).toBeGreaterThan(0);
    expect(rm.sync.stale).toBe(false);
    const future = (await app.inject({ url: `/api/weeks?team=${team.id}&weekOf=2027-03-01`, headers: { cookie } })).json();
    expect(future.sync.stale).toBe(false);
    expect(future.developers[0].lastWeek.metrics.throughput).toBe(0);
    const statuses = new Set(rm.groups.flatMap((g: { items: { status: string }[] }) => g.items.map((b) => b.status)));
    expect(rm.groups.some((g: { status: string }) => g.status === 'late')).toBe(true);
    const cmp = (await app.inject({ url: `/api/reports?team=${team.id}&from=2026-11-02&to=2026-11-29`, headers: { cookie } })).json();
    expect(cmp.previous).toMatchObject({ from: '2026-10-05', to: '2026-11-01' });
    expect(cmp.outlook.length).toBeGreaterThan(0);
    expect(r.previous).toBeNull();
    expect(statuses.has('on-track')).toBe(true);
  });

  it('SEED_DEMO_TEAMS=0 boots empty', async () => {
    app = await mkApp({ SEED_DEMO_TEAMS: '0' });
    const cookie = await login(app);
    expect((await app.inject({ url: '/api/teams', headers: { cookie } })).json()).toEqual([]);
  });

  it('an unsynced team returns an empty stale payload, never NaN', async () => {
    app = await mkApp({ SEED_DEMO_TEAMS: '0' });
    const cookie = await login(app);
    const t = (await app.inject({ method: 'POST', url: '/api/teams', headers: { ...H, cookie }, payload: { name: 'New', members: [{ login: 'ghost-dev', availabilityPct: 100 }] } })).json();
    const w = (await app.inject({ url: `/api/weeks?team=${t.id}`, headers: { cookie } })).json();
    expect(w.sync).toMatchObject({ lastSyncedAt: null, stale: true });
    expect(JSON.stringify(w)).not.toMatch(/NaN|null,"utilizationPct"/);
    expect(w.developers[0].lastWeek.metrics.utilizationPct).toBe(0);
  });
});
