import { afterEach, describe, expect, it } from 'vitest';
import type { WorkItem } from '@dev-util/shared';
import type { App } from '../src/index.js';
import { H, login, mkApp, NOW, pr } from './helpers.js';

let app: App;
afterEach(() => app.close());

describe('performance', () => {
  it('serves a 20-developer, 12-week report in under 500 ms', async () => {
    app = await mkApp({ SEED_DEMO_TEAMS: '0' });
    const cookie = await login(app);
    const logins = Array.from({ length: 20 }, (_, i) => `dev${i}`);
    const t = (await app.inject({ method: 'POST', url: '/api/teams', headers: { ...H, cookie }, payload: { name: 'Big', members: logins.map((l) => ({ login: l, availabilityPct: 100 })) } })).json();
    const now = new Date(NOW).getTime();
    for (const [i, l] of logins.entries()) {
      const items: WorkItem[] = Array.from({ length: 60 }, (_, k) => {
        const merged = new Date(now - (k * 1.4 + 1) * 86_400_000).toISOString();
        const created = new Date(now - (k * 1.4 + 3) * 86_400_000).toISOString();
        return pr({ id: `o/r#${i * 100 + k}`, author: l, assignees: [l], createdAt: created, mergedAt: merged, events: [{ at: created, actor: l, type: 'authored' }, { at: merged, actor: l, type: 'merged' }] });
      });
      app.ctx.store.saveSlice(l, ['2026-11-30', 'open'], items, new Date(NOW));
    }
    const url = `/api/reports?team=${t.id}&from=2026-09-07&to=2026-11-29&summary=0`;
    await app.inject({ url, headers: { cookie } });
    const start = performance.now();
    const r = await app.inject({ url, headers: { cookie } });
    expect(performance.now() - start).toBeLessThan(500);
    expect(r.json().individuals).toHaveLength(20);
  });
});
