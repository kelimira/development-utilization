import { hashPassword } from '../src/auth.js';
import { loadConfig } from '../src/config.js';
import type { Config } from '../src/config.js';
import { buildApp } from '../src/index.js';
import type { App, AppOpts } from '../src/index.js';
import type { WorkItem } from '@dev-util/shared';

export const PASSWORD = 'correct horse battery';
export const NOW = '2026-12-02T12:00:00Z';
let hash: string | undefined;

export async function mkConfig(env: Record<string, string> = {}): Promise<Config> {
  hash ??= await hashPassword(PASSWORD);
  const fixture = (env.DATA_SOURCE ?? 'fixture') === 'fixture';
  return loadConfig({ DATA_SOURCE: 'fixture', DB_PATH: ':memory:', APP_PASSWORD_HASH: hash, ...(fixture ? { FIXTURE_NOW: NOW } : {}), ...env });
}

export async function mkApp(env: Record<string, string> = {}, extra: Partial<AppOpts> = {}): Promise<App> {
  return buildApp({ config: await mkConfig(env), ...extra });
}

export const H = { 'x-requested-with': 'test' };

export async function login(app: App): Promise<string> {
  const r = await app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { password: PASSWORD } });
  const c = r.cookies.find((x) => x.name === 'sid');
  if (!c) throw new Error('no session cookie');
  return `sid=${c.value}`;
}

export function pr(over: Partial<WorkItem> & { id: string }): WorkItem {
  return {
    kind: 'pr',
    repo: 'o/r',
    number: 1,
    title: 't',
    url: 'https://github.com/o/r/pull/1',
    author: 'a',
    assignees: ['a'],
    labels: [],
    workType: 'feature',
    state: 'merged',
    createdAt: '2026-11-23T10:00:00Z',
    updatedAt: '2026-11-24T10:00:00Z',
    mergedAt: '2026-11-24T10:00:00Z',
    events: [
      { at: '2026-11-23T10:00:00Z', actor: 'a', type: 'authored' },
      { at: '2026-11-24T10:00:00Z', actor: 'a', type: 'merged' },
    ],
    ...over,
  };
}
