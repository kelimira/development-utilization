import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GitHubSource } from '../src/github/source.js';
import type { App } from '../src/index.js';
import { H, login, mkApp, NOW, PASSWORD } from './helpers.js';

const TOKEN = 'ghp_SENTINELtoken1234567890';
let app: App | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
  vi.restoreAllMocks();
});

describe('secret safety', () => {
  it('never exposes the token via responses, errors, logs or the DB', async () => {
    const lines: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((c: string | Uint8Array) => (lines.push(String(c)), true));
    const source: GitHubSource = {
      fetchActivity: async () => {
        throw new Error(`request to https://api.github.com failed with ${TOKEN}`);
      },
      fetchOpenBacklog: async () => [],
    };
    app = await mkApp({ DATA_SOURCE: 'github', GITHUB_TOKEN: TOKEN, GITHUB_ORGS: 'acme', SEED_DEMO_TEAMS: '0' }, { source, logger: true, now: () => new Date(NOW) });
    const cookie = await login(app);
    const t = (await app.inject({ method: 'POST', url: '/api/teams', headers: { ...H, cookie }, payload: { name: 'T', members: [{ login: 'ada', availabilityPct: 100 }] } })).json();
    const bodies: string[] = [];
    const grab = async (p: Promise<{ headers: object; body: string }>) => {
      const r = await p;
      bodies.push(JSON.stringify(r.headers) + r.body);
    };
    const run = (await app.inject({ method: 'POST', url: '/api/sync', headers: { ...H, cookie }, payload: { team: t.id } })).json().runId;
    for (let i = 0; i < 50; i++) {
      const s = (await app.inject({ url: `/api/sync/${run}`, headers: { cookie } })).json();
      if (s.status !== 'running') break;
      await new Promise((r) => setTimeout(r, 10));
    }
    for (const url of ['/api/teams', `/api/weeks?team=${t.id}`, `/api/reports?team=${t.id}&from=2026-11-01&to=2026-11-30&format=csv`, `/api/roadmap?team=${t.id}`, `/api/sync/${run}`, '/api/auth/me', '/healthz', '/api/nope', '/api/weeks?team=%00']) await grab(app.inject({ url, headers: { cookie } }));
    await grab(app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { password: 'bad' } }));
    await grab(app.inject({ method: 'POST', url: '/api/teams', headers: { ...H, cookie }, payload: '{bad json' }));
    const dump = JSON.stringify(['work_items', 'sync_runs', 'sync_coverage', 'sessions', 'teams'].map((tb) => app?.ctx.store.db.prepare(`SELECT * FROM ${tb}`).all()));
    expect([...bodies, dump, ...lines].join('\n')).not.toContain('SENTINEL');
    expect([...bodies, ...lines].join('\n')).not.toContain(PASSWORD);
  });

  it('returns no stack trace on server errors', async () => {
    app = await mkApp();
    const cookie = await login(app);
    vi.spyOn(app.ctx.store, 'listTeams').mockImplementation(() => {
      throw new Error('db exploded at /secret/path.ts:1');
    });
    const r = await app.inject({ url: '/api/teams', headers: { cookie } });
    expect(r.statusCode).toBe(500);
    expect(r.json()).toEqual({ error: 'Internal error' });
  });
});
