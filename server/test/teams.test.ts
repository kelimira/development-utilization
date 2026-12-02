import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { App } from '../src/index.js';
import { H, login, mkApp } from './helpers.js';

let app: App;
let cookie: string;
beforeEach(async () => {
  app = await mkApp({ SEED_DEMO_TEAMS: '0' });
  cookie = await login(app);
});
afterEach(() => app.close());

const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) =>
  app.inject({ method, url, headers: { ...H, cookie }, ...(payload === undefined ? {} : { payload: payload as object }) });

describe('teams', () => {
  it('creates, reads, renames, edits members and deletes', async () => {
    const created = (await call('POST', '/api/teams', { name: 'Core', members: [{ login: 'ada', availabilityPct: 100 }] })).json();
    expect((await call('GET', '/api/teams')).json()).toHaveLength(1);
    const put = await call('PUT', `/api/teams/${created.id}`, { name: 'Core 2', members: [{ login: 'bob', availabilityPct: 60 }, { login: 'cy', availabilityPct: 100 }] });
    expect(put.statusCode).toBe(200);
    expect((await call('GET', `/api/teams/${created.id}`)).json()).toMatchObject({ name: 'Core 2', members: [{ login: 'bob', availabilityPct: 60 }, { login: 'cy' }] });
    expect((await call('DELETE', `/api/teams/${created.id}`)).statusCode).toBe(204);
    expect((await call('GET', `/api/teams/${created.id}`)).statusCode).toBe(404);
    expect((await call('PUT', '/api/teams/nope', { name: 'x', members: [] })).statusCode).toBe(404);
  });

  it('cascades members on delete but keeps cached work items', async () => {
    const t = (await call('POST', '/api/teams', { name: 'T', members: [{ login: 'a', availabilityPct: 100 }] })).json();
    const { store } = app.ctx;
    store.saveSlice('a', ['2026-11-23'], [{ ...(await import('./helpers.js')).pr({ id: 'o/r#1' }) }], new Date());
    await call('DELETE', `/api/teams/${t.id}`);
    const count = (sql: string) => (store.db.prepare(sql).get() as { c: number }).c;
    expect(count('SELECT COUNT(*) c FROM team_members')).toBe(0);
    expect(count('SELECT COUNT(*) c FROM work_items')).toBe(1);
    expect(count('SELECT COUNT(*) c FROM item_links')).toBeGreaterThan(0);
  });

  it.each([
    ['empty name', { name: '', members: [] }],
    ['long name', { name: 'x'.repeat(81), members: [] }],
    ['bad login', { name: 'T', members: [{ login: 'a b', availabilityPct: 100 }] }],
    ['availability 0', { name: 'T', members: [{ login: 'a', availabilityPct: 0 }] }],
    ['availability 101', { name: 'T', members: [{ login: 'a', availabilityPct: 101 }] }],
    ['too many members', { name: 'T', members: Array.from({ length: 201 }, (_, i) => ({ login: `u${i}`, availabilityPct: 100 })) }],
    ['missing members', { name: 'T' }],
  ])('rejects %s with a generic 400', async (_n, body) => {
    const r = await call('POST', '/api/teams', body);
    expect(r.statusCode).toBe(400);
    expect(r.json()).toEqual({ error: 'Invalid request' });
  });

  it('stores SQL-injection strings literally', async () => {
    const name = "x'); DROP TABLE teams;--";
    const t = (await call('POST', '/api/teams', { name, members: [] })).json();
    expect((await call('GET', `/api/teams/${t.id}`)).json().name).toBe(name);
    expect((await call('GET', '/api/teams')).json()).toHaveLength(1);
  });

  it('validates query input on data routes without leaking details', async () => {
    const t = (await call('POST', '/api/teams', { name: 'T', members: [] })).json();
    for (const url of [`/api/weeks?team=${t.id}&weekOf=bad`, `/api/reports?team=${t.id}&from=2026-02-01&to=2026-01-01`, `/api/reports?team=${t.id}&from=2020-01-01&to=2026-01-01`, `/api/roadmap?team=${t.id}&horizonWeeks=9999`]) {
      const r = await call('GET', url);
      expect(r.statusCode, url).toBe(400);
      expect(r.body).not.toMatch(/at .*\.ts|stack/);
    }
  });
});

describe('team logins', () => {
  it('lowercases logins and rejects case-insensitive duplicates', async () => {
    const ok = await call('POST', '/api/teams', { name: 'C', members: [{ login: 'Ada-L', availabilityPct: 100 }] });
    expect(ok.json().members[0].login).toBe('ada-l');
    const dup = await call('POST', '/api/teams', { name: 'D', members: [{ login: 'ada', availabilityPct: 100 }, { login: 'ADA', availabilityPct: 50 }] });
    expect(dup.statusCode).toBe(400);
  });
  it('drops reassigned open items from a login on the next open sync', async () => {
    const { pr: mk } = await import('./helpers.js');
    const { store } = app.ctx;
    const issue = { ...mk({ id: 'o/r#9', kind: 'issue', state: 'open', author: 'z', assignees: ['ada'] }), mergedAt: undefined, events: [] };
    store.saveSlice('ada', ['open'], [issue], new Date());
    expect(store.itemsFor(['ada'])).toHaveLength(1);
    store.saveSlice('ada', ['open'], [], new Date());
    expect(store.itemsFor(['ada'])).toHaveLength(0);
  });
  it('closes open authored PRs missing from the open backlog and keeps history on unassigned issues', async () => {
    const { pr: mk } = await import('./helpers.js');
    const { store } = app.ctx;
    const openPr = mk({ id: 'o/r#10', state: 'open', author: 'ada', assignees: [], mergedAt: undefined, events: [] });
    const issue = mk({ id: 'o/r#11', kind: 'issue', state: 'open', author: 'z', assignees: ['ada'], mergedAt: undefined, events: [{ at: '2026-11-24T10:00:00Z', actor: 'ada', type: 'closed' }] });
    store.saveSlice('ada', ['2026-11-23'], [openPr, issue], new Date());
    store.saveSlice('ada', ['open'], [], new Date());
    const items = store.itemsFor(['ada']);
    expect(items.find((i) => i.id === 'o/r#10')?.state).toBe('closed');
    expect(items.map((i) => i.id)).toContain('o/r#11');
  });
});
