import { spawnSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { workItemSchema, loginSchema, teamInputSchema, rangeSchema } from '@dev-util/shared';
import { loadConfig } from '../src/config.js';
import { pr } from './helpers.js';

const base = { APP_PASSWORD_HASH: 'scrypt$16384$8$1$ab$cd' };
const gh = { ...base, DATA_SOURCE: 'github', GITHUB_TOKEN: 'tok', GITHUB_ORGS: 'acme' };

describe('config', () => {
  it('accepts valid github config and defaults', () => {
    const c = loadConfig(gh);
    expect(c.orgs).toEqual(['acme']);
    expect(c.trustProxy).toBe(false);
    expect(c.port).toBe(3000);
  });
  it('rejects injection in GITHUB_ORGS, empty orgs, missing token and bad hash', () => {
    expect(() => loadConfig({ ...gh, GITHUB_ORGS: 'a OR is:public' })).toThrow(/invalid org/);
    expect(() => loadConfig({ ...gh, GITHUB_ORGS: '' })).toThrow(/org/);
    expect(() => loadConfig({ ...gh, GITHUB_TOKEN: '' })).toThrow(/GITHUB_TOKEN/);
    expect(() => loadConfig({ ...gh, APP_PASSWORD_HASH: 'plain' })).toThrow(/APP_PASSWORD_HASH/);
  });
  it('fixture mode needs no token; FIXTURE_NOW is fixture-only; HOLIDAYS validated', () => {
    expect(loadConfig({ ...base, DATA_SOURCE: 'fixture' }).dataSource).toBe('fixture');
    expect(() => loadConfig({ ...gh, FIXTURE_NOW: '2026-01-01' })).toThrow(/FIXTURE_NOW/);
    expect(() => loadConfig({ ...base, DATA_SOURCE: 'fixture', HOLIDAYS: 'x' })).toThrow(/holiday/);
  });
  it('error message does not echo the token', () => {
    expect(() => loadConfig({ ...gh, GITHUB_TOKEN: 'sekret-token', GITHUB_ORGS: 'bad org' })).toThrow(/^(?!.*sekret-token)/s);
  });
});

describe('schemas', () => {
  it.each(['data:text/html,x', 'javascript:alert(1)', 'https://evil.com/x', 'http://github.com/x', 'https://github.com.evil.com/x'])('rejects url %s', (url) => {
    expect(workItemSchema.safeParse(pr({ id: 'x', url })).success).toBe(false);
  });
  it('accepts github url', () => expect(workItemSchema.safeParse(pr({ id: 'x' })).success).toBe(true));
  it('validates logins, team input and ranges', () => {
    expect(loginSchema.safeParse("a'; DROP TABLE x;--").success).toBe(false);
    expect(teamInputSchema.safeParse({ name: '', members: [] }).success).toBe(false);
    expect(teamInputSchema.safeParse({ name: 'x', members: [{ login: 'a', availabilityPct: 0 }] }).success).toBe(false);
    expect(teamInputSchema.safeParse({ name: 'x', members: Array.from({ length: 201 }, (_, i) => ({ login: `u${i}`, availabilityPct: 100 })) }).success).toBe(false);
    expect(rangeSchema.safeParse({ from: '2026-02-01', to: '2026-01-01' }).success).toBe(false);
    expect(rangeSchema.safeParse({ from: '2020-01-01', to: '2026-01-01' }).success).toBe(false);
    expect(rangeSchema.safeParse({ from: '2026-02-30', to: '2026-03-01' }).success).toBe(false);
    expect(rangeSchema.safeParse({ from: '2026-01-01', to: '2026-03-01' }).success).toBe(true);
  });
});

describe('boot', () => {
  const srv = fileURLToPath(new URL('..', import.meta.url));
  const run = (env: Record<string, string>) =>
    spawnSync('npx', ['tsx', 'src/index.ts'], { cwd: srv, env: { PATH: process.env.PATH ?? '', ...env }, encoding: 'utf8', timeout: 3000, killSignal: 'SIGKILL' });

  it('cleans banner/quotes from APP_PASSWORD_HASH and reports all problems', () => {
    expect(loadConfig({ DATA_SOURCE: 'fixture', APP_PASSWORD_HASH: " APP_PASSWORD_HASH='scrypt$16384$8$1$ab$cd' " }).passwordHash).toBe('scrypt$16384$8$1$ab$cd');
    expect(() => loadConfig({ APP_PASSWORD_HASH: '' })).toThrow(/APP_PASSWORD_HASH.*GITHUB_TOKEN/);
  });

  it('exits cleanly without a stack trace on bad config', () => {
    const r = run({ DATA_SOURCE: 'fixture', APP_PASSWORD_HASH: '\n> hash-password\nscrypt$1' });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/Invalid configuration/);
    expect(r.stderr).not.toMatch(/\n\s+at /);
  });

  it('loads the repo-root .env', () => {
    const f = fileURLToPath(new URL('../../.env', import.meta.url));
    expect(existsSync(f)).toBe(false);
    writeFileSync(f, "DATA_SOURCE=fixture\nPORT=3917\nDB_PATH=:memory:\nAPP_PASSWORD_HASH='scrypt$16384$8$1$ab$cd'\n");
    try {
      const r = run({});
      expect(r.stderr).not.toMatch(/Invalid configuration/);
    } finally {
      rmSync(f);
    }
  });
});
