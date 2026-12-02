import type { Envelope } from '@dev-util/shared';
import type { Config } from './config.js';
import type { Store } from './db.js';
import { addWeeks, isoDate, weekStart } from './domain/weeks.js';
import type { GitHubSource } from './github/source.js';
import type { SyncRegistry } from './syncRegistry.js';

export type Ctx = { config: Config; store: Store; source: GitHubSource; registry: SyncRegistry; now: () => Date };

export const CLOSED_TTL_MS = 24 * 3_600_000;
export const LIVE_TTL_MS = 10 * 60_000;

/** Coverage keys a view needs: one per week plus the open-backlog slice. */
export function requiredKeys(weeks: Date[], withOpen: boolean): string[] {
  return [...weeks.map(isoDate), ...(withOpen ? ['open'] : [])];
}

function fresh(ctx: Ctx, key: string, fetchedAt: string | undefined): boolean {
  if (!fetchedAt) return false;
  if (ctx.config.dataSource === 'fixture') return true;
  const age = ctx.now().getTime() - Date.parse(fetchedAt);
  const closed = key !== 'open' && addWeeks(new Date(`${key}T00:00:00Z`), 1) <= weekStart(ctx.now());
  return age < (closed ? CLOSED_TTL_MS : LIVE_TTL_MS);
}

/** Weeks that have not started yet cannot have synced data, so they never make a view stale. */
export function staleKeys(ctx: Ctx, login: string, keys: string[]): string[] {
  const cov = ctx.store.coverage(login);
  const current = isoDate(weekStart(ctx.now()));
  return keys.filter((k) => (k === 'open' || k <= current) && !fresh(ctx, k, cov.get(k)));
}

export function envelope(ctx: Ctx, teamId: string, logins: string[], keys: string[]): Envelope {
  let last: string | null = null;
  let stale = false;
  const missing: { login: string; reason: string }[] = [];
  for (const l of logins) {
    const cov = ctx.store.coverage(l);
    const gaps = keys.filter((k) => k !== 'open' && k <= isoDate(weekStart(ctx.now())) && !cov.has(k)).length;
    if (gaps > 0) missing.push({ login: l, reason: `No synced data for ${gaps} week(s) in this range` });
    for (const t of cov.values()) if (last === null || t > last) last = t;
    if (staleKeys(ctx, l, keys).length > 0) stale = true;
  }
  if (last === null) stale = true;
  const run = ctx.store.lastRun(teamId);
  const running = ctx.registry.runningFor(teamId);
  return {
    sync: { lastSyncedAt: last, stale, ...(running ? { runningRunId: running } : {}) },
    warnings: [...(run?.warnings ?? []), ...missing],
    truncated: run?.truncated ?? false,
  };
}
