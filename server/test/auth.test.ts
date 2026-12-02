import { afterEach, describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword, Sessions, IDLE_MS } from '../src/auth.js';
import { openDb } from '../src/db.js';
import { Lru, LoginLimiter } from '../src/ratelimit.js';
import type { App } from '../src/index.js';
import { H, login, mkApp, PASSWORD } from './helpers.js';

let app: App | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

const ROUTES: [string, string][] = [
  ['GET', '/api/teams'], ['POST', '/api/teams'], ['GET', '/api/teams/x'], ['PUT', '/api/teams/x'], ['DELETE', '/api/teams/x'],
  ['GET', '/api/weeks?team=x'], ['GET', '/api/reports?team=x&from=2026-01-01&to=2026-01-02'], ['GET', '/api/roadmap?team=x'],
  ['POST', '/api/sync'], ['GET', '/api/sync/x'],
];

describe('auth', () => {
  it('returns 401 on every protected route without a session; /healthz is public', async () => {
    app = await mkApp();
    for (const [method, url] of ROUTES) {
      const r = await app.inject({ method: method as 'GET', url, headers: H, payload: method === 'GET' ? undefined : {} });
      expect(r.statusCode, `${method} ${url}`).toBe(401);
    }
    expect((await app.inject('/healthz')).statusCode).toBe(200);
    expect((await app.inject('/api/auth/me')).statusCode).toBe(401);
  });

  it('login sets a hardened cookie, stores only a hash, regenerates per login, and logout invalidates', async () => {
    app = await mkApp();
    const c1 = await login(app);
    const r = await app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { password: PASSWORD } });
    const cookie = r.cookies[0];
    expect(cookie).toMatchObject({ name: 'sid', httpOnly: true, sameSite: 'Strict' });
    const c2 = `sid=${cookie?.value}`;
    expect(c2).not.toBe(c1);
    const dump = JSON.stringify(app.ctx.store.db.prepare('SELECT * FROM sessions').all());
    expect(dump).not.toContain(cookie?.value ?? 'x');
    expect(dump).not.toContain(c1.slice(4));
    expect((await app.inject({ url: '/api/teams', headers: { cookie: c2 } })).statusCode).toBe(200);
    await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { ...H, cookie: c2 } });
    expect((await app.inject({ url: '/api/teams', headers: { cookie: c2 } })).statusCode).toBe(401);
  });

  it('sets Secure in production', async () => {
    app = await mkApp({ NODE_ENV: 'production' });
    const r = await app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { password: PASSWORD } });
    expect(r.cookies[0]?.secure).toBe(true);
  });

  it('wrong password gets 401 without detail; the 6th attempt in a minute gets 429', async () => {
    app = await mkApp();
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { password: 'nope' } })).statusCode);
    expect(codes).toEqual([401, 401, 401, 401, 401, 429]);
  });

  it('rejects mutations without X-Requested-With or with a foreign Origin', async () => {
    app = await mkApp();
    const cookie = await login(app);
    const body = { name: 'T', members: [] };
    expect((await app.inject({ method: 'POST', url: '/api/teams', headers: { cookie }, payload: body })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/api/teams', headers: { ...H, cookie, origin: 'https://evil.example', host: 'localhost:3000' }, payload: body })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/api/teams', headers: { ...H, cookie, origin: 'http://localhost:3000', host: 'localhost:3000' }, payload: body })).statusCode).toBe(201);
  });

  it('ignores X-Forwarded-For unless TRUST_PROXY is set', async () => {
    const attempt = (a: App, i: number) =>
      a.inject({ method: 'POST', url: '/api/auth/login', headers: { ...H, 'x-forwarded-for': `10.0.0.${i}` }, payload: { password: 'nope' } });
    app = await mkApp();
    const spoofed = await Promise.all([0, 1, 2, 3, 4, 5].map((i) => attempt(app as App, i)));
    expect(spoofed.map((r) => r.statusCode)).toContain(429);
    await app.close();
    app = await mkApp({ TRUST_PROXY: '1' });
    const trusted = await Promise.all([0, 1, 2, 3, 4, 5].map((i) => attempt(app as App, i)));
    expect(trusted.map((r) => r.statusCode)).not.toContain(429);
  });
});

describe('primitives', () => {
  it('scrypt verifies the right password and rejects wrong or malformed hashes', async () => {
    const h = await hashPassword('s3cret-pass-phrase');
    expect(h).toMatch(/^scrypt\$16384\$8\$1\$[0-9a-f]+\$[0-9a-f]+$/);
    expect(await verifyPassword('s3cret-pass-phrase', h)).toBe(true);
    expect(await verifyPassword('wrong', h)).toBe(false);
    expect(await verifyPassword('x', 'garbage')).toBe(false);
  });

  it('sessions expire at 8h idle and 24h absolute', () => {
    let t = 1_000_000;
    const s = new Sessions(openDb(':memory:'), () => t);
    const a = s.create();
    t += IDLE_MS - 1;
    expect(s.validate(a)).toBe(true);
    t += IDLE_MS;
    expect(s.validate(a)).toBe(false);
    const b = s.create();
    // Stay active every <8h for ~21h: still valid.
    for (let i = 0; i < 3; i++) {
      t += IDLE_MS - 1000;
      expect(s.validate(b)).toBe(true);
    }
    // Crosses 24h since creation while idle gap is < 8h: only absolute expiry can reject.
    t += IDLE_MS - 1000;
    expect(s.validate(b)).toBe(false);
    expect(s.validate(undefined)).toBe(false);
  });

  it('LRU stays bounded; the global failure limiter trips at 20', () => {
    const lru = new Lru<number>(3);
    for (let i = 0; i < 10; i++) lru.set(`k${i}`, i);
    expect(lru.size).toBe(3);
    let t = 0;
    const l = new LoginLimiter(() => t, { keys: 5 });
    for (let i = 0; i < 20; i++) l.recordFailure();
    expect(l.allow('1.1.1.1')).toBe(false);
    t += 61_000;
    expect(l.allow('1.1.1.1')).toBe(true);
    for (let i = 0; i < 50; i++) l.allow(`ip${i}`);
    expect(l.trackedKeys).toBeLessThanOrEqual(5);
  });
});
