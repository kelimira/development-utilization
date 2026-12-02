import { afterEach, describe, expect, it } from 'vitest';
import type { WorkItem } from '@dev-util/shared';
import { windows } from '../src/routes/sync.js';
import type { GitHubSource } from '../src/github/source.js';
import { GitHubRateLimitError } from '../src/github/source.js';
import type { App } from '../src/index.js';
import { H, login, mkApp, NOW, pr } from './helpers.js';

const GH = { DATA_SOURCE: 'github', GITHUB_TOKEN: 'tok', GITHUB_ORGS: 'acme', SEED_DEMO_TEAMS: '0' };
let app: App | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

function stub(over: Partial<GitHubSource> & { onActivity?: (login: string) => void } = {}) {
  const log = { activity: 0, backlog: 0 };
  const source: GitHubSource = {
    fetchActivity: over.fetchActivity ?? (async (l) => {
      log.activity++;
      over.onActivity?.(l);
      return { items: [pr({ id: `o/r#${l}`, author: l, assignees: [l] })], truncated: false };
    }),
    fetchOpenBacklog: over.fetchOpenBacklog ?? (async () => (log.backlog++, [] as WorkItem[])),
  };
  return { source, log };
}

async function setup(source: GitHubSource, members = ['ada', 'bob']) {
  app = await mkApp(GH, { source, now: () => new Date(NOW) });
  const cookie = await login(app);
  const t = (await app.inject({ method: 'POST', url: '/api/teams', headers: { ...H, cookie }, payload: { name: 'T', members: members.map((l) => ({ login: l, availabilityPct: 100 })) } })).json();
  return { app, cookie, team: t.id as string };
}

const waitDone = async (a: App, cookie: string, runId: string) => {
  for (let i = 0; i < 100; i++) {
    const r = (await a.inject({ url: `/api/sync/${runId}`, headers: { cookie } })).json();
    if (r.status !== 'running') return r;
    await new Promise((r2) => setTimeout(r2, 10));
  }
  throw new Error('sync did not finish');
};

describe('sync lifecycle', () => {
  it('returns 202 with Retry-After and fills the cache; GET routes never call GitHub', async () => {
    const { source, log } = stub();
    const { app: a, cookie, team } = await setup(source);
    const r = await a.inject({ method: 'POST', url: '/api/sync', headers: { ...H, cookie }, payload: { team } });
    expect(r.statusCode).toBe(202);
    expect(r.headers['retry-after']).toBe('2');
    const done = await waitDone(a, cookie, r.json().runId);
    expect(done.status).toBe('done');
    const before = { ...log };
    const w = (await a.inject({ url: `/api/weeks?team=${team}&weekOf=2026-12-02`, headers: { cookie } })).json();
    await a.inject({ url: `/api/reports?team=${team}&from=2026-11-01&to=2026-11-30`, headers: { cookie } });
    await a.inject({ url: `/api/roadmap?team=${team}`, headers: { cookie } });
    expect(log).toEqual(before);
    expect(w.sync.lastSyncedAt).not.toBeNull();
    expect(w.sync.stale).toBe(false);
  });

  it('a repeat sync within the TTL hits the cache and makes no further calls', async () => {
    const { source, log } = stub();
    const { app: a, cookie, team } = await setup(source);
    const run = async () => waitDone(a, cookie, (await a.inject({ method: 'POST', url: '/api/sync', headers: { ...H, cookie }, payload: { team } })).json().runId);
    await run();
    const first = { ...log };
    await run();
    expect(log).toEqual(first);
  });

  it('coalesces concurrent syncs for a team', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((res) => (release = res));
    const { source } = stub({ fetchActivity: async () => (await gate, { items: [], truncated: false }) });
    const { app: a, cookie, team } = await setup(source);
    const post = () => a.inject({ method: 'POST', url: '/api/sync', headers: { ...H, cookie }, payload: { team } });
    const [r1, r2] = [await post(), await post()];
    expect(r1.json().runId).toBe(r2.json().runId);
    release();
    await waitDone(a, cookie, r1.json().runId);
  });

  it('widens an in-flight sync with a follow-up run and accepts single-bound ranges', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((res) => (release = res));
    const seen: string[] = [];
    const { source } = stub({ fetchActivity: async (_l, f) => (await gate, seen.push(f.toISOString().slice(0, 10)), { items: [], truncated: false }) });
    const { app: a, cookie, team } = await setup(source, ['ada']);
    const post = (payload: object) => a.inject({ method: 'POST', url: '/api/sync', headers: { ...H, cookie }, payload });
    const first = await post({ team });
    const wide = await post({ team, from: '2026-06-01' });
    expect(wide.statusCode).toBe(202);
    expect(wide.json().runId).toBe(first.json().runId);
    release();
    for (let i = 0; i < 200 && !seen.some((d) => d <= '2026-06-01'); i++) await new Promise((r) => setTimeout(r, 10));
    expect(seen.some((d) => d <= '2026-06-01')).toBe(true);
    expect((await post({ team, from: '2024-06-01' })).statusCode).toBe(202);
    expect((await post({ team, to: '2026-06-01' })).statusCode).toBe(202);
  });

  it('close() mid-sync aborts, writes nothing afterwards and holds no transaction during fetch', async () => {
    let inTx: boolean | undefined;
    let started: () => void = () => undefined;
    const startedP = new Promise<void>((res) => (started = res));
    let writes = 0;
    const source: GitHubSource = {
      fetchActivity: async (_l, _f, _t, signal) => {
        inTx = app?.ctx.store.db.isTransaction;
        started();
        await new Promise((_res, rej) => signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))));
        return { items: [], truncated: false };
      },
      fetchOpenBacklog: async () => [],
    };
    const { app: a, cookie, team } = await setup(source);
    const orig = a.ctx.store.saveSlice.bind(a.ctx.store);
    a.ctx.store.saveSlice = (...args) => (writes++, orig(...args));
    await a.inject({ method: 'POST', url: '/api/sync', headers: { ...H, cookie }, payload: { team } });
    await startedP;
    await a.close();
    app = undefined;
    expect(inTx).toBe(false);
    expect(writes).toBe(0);
  });

  it('one developer failing yields a warning and the rest of the data', async () => {
    const { source } = stub({
      fetchActivity: async (l) => {
        if (l === 'bob') throw new Error('boom with secret tok');
        return { items: [pr({ id: 'o/r#1', author: l, assignees: [l] })], truncated: false };
      },
    });
    const { app: a, cookie, team } = await setup(source);
    const run = (await a.inject({ method: 'POST', url: '/api/sync', headers: { ...H, cookie }, payload: { team } })).json().runId;
    const done = await waitDone(a, cookie, run);
    expect(done.status).toBe('done');
    expect(done.warnings).toEqual([{ login: 'bob', reason: 'GitHub request failed' }]);
    expect(JSON.stringify(done)).not.toContain('tok');
    expect(a.ctx.store.itemsFor(['ada'])).toHaveLength(1);
  });

  it('a rate-limit error aborts the sync with a clear message', async () => {
    const { source } = stub({ fetchActivity: async () => { throw new GitHubRateLimitError('GitHub rate limit nearly exhausted (50 left)'); } });
    const { app: a, cookie, team } = await setup(source);
    const run = (await a.inject({ method: 'POST', url: '/api/sync', headers: { ...H, cookie }, payload: { team } })).json().runId;
    const done = await waitDone(a, cookie, run);
    expect(done.status).toBe('failed');
    expect(done.warnings[0].reason).toMatch(/rate limit/);
  });

  it('propagates truncated and validates the request', async () => {
    const { source } = stub({ fetchActivity: async () => ({ items: [], truncated: true }) });
    const { app: a, cookie, team } = await setup(source);
    const run = (await a.inject({ method: 'POST', url: '/api/sync', headers: { ...H, cookie }, payload: { team, from: '2026-10-01', to: '2026-10-31' } })).json().runId;
    expect((await waitDone(a, cookie, run)).truncated).toBe(true);
    const bad = await a.inject({ method: 'POST', url: '/api/sync', headers: { ...H, cookie }, payload: { team, from: '2020-01-01', to: '2026-12-01' } });
    expect(bad.statusCode).toBe(400);
    expect((await a.inject({ method: 'POST', url: '/api/sync', headers: { ...H, cookie }, payload: { team: 'missing' } })).statusCode).toBe(404);
    expect((await a.inject({ url: '/api/sync/unknown', headers: { cookie } })).statusCode).toBe(404);
  });
});

describe('windows', () => {
  it('groups contiguous weeks into single windows', () => {
    const w = windows(['2026-11-09', '2026-11-16', '2026-11-30']);
    expect(w.map((x) => x.keys)).toEqual([['2026-11-09', '2026-11-16'], ['2026-11-30']]);
    expect(w[0]?.to.toISOString()).toBe('2026-11-23T00:00:00.000Z');
  });
});

describe('sync range handling', () => {
  it('accepts a 730-day report window and a historical window, rejects invalid ranges even while a run is active', async () => {
    const s = stub();
    const { app: a, cookie, team } = await setup(s.source);
    const post = (payload: object) => a.inject({ method: 'POST', url: '/api/sync', headers: { ...H, cookie }, payload: { team, ...payload } });
    expect((await post({ from: '2024-12-01', to: '2026-12-01' })).statusCode).toBe(202);
    expect((await post({ from: '2026-12-01', to: '2024-12-01' })).statusCode).toBe(400);
    expect((await post({ from: '1970-01-01', to: '2026-12-01' })).statusCode).toBe(400);
  });
  it('accepts a historical window older than two years', async () => {
    const { app: a, cookie, team } = await setup(stub().source);
    const r = await a.inject({ method: 'POST', url: '/api/sync', headers: { ...H, cookie }, payload: { team, from: '2024-01-01', to: '2024-06-01' } });
    expect(r.statusCode).toBe(202);
  });
});
