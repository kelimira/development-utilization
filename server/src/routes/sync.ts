import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { dateSchema } from '@dev-util/shared';
import { staleKeys, envelope } from '../context.js';
import type { Ctx } from '../context.js';
import { isBot } from '../domain/metrics.js';
import { addDays, addWeeks, isoDate, parseDate, weekStart, weekStarts } from '../domain/weeks.js';
import { GitHubAuthError, GitHubRateLimitError } from '../github/source.js';

const CONCURRENCY = 4;
const bodySchema = z.object({ team: z.string().min(1).max(64), from: dateSchema.optional(), to: dateSchema.optional() });

/** Groups sorted Monday keys into contiguous [from, to) windows. */
export function windows(keys: string[]): { from: Date; to: Date; keys: string[] }[] {
  const out: { from: Date; to: Date; keys: string[] }[] = [];
  for (const k of [...keys].sort()) {
    const d = parseDate(k);
    const last = out[out.length - 1];
    if (last && last.to.getTime() === d.getTime()) {
      last.to = addWeeks(d, 1);
      last.keys.push(k);
    } else out.push({ from: d, to: addWeeks(d, 1), keys: [k] });
  }
  return out;
}

const reason = (e: unknown): string =>
  e instanceof GitHubAuthError || e instanceof GitHubRateLimitError ? e.message : e instanceof Error && e.name === 'AbortError' ? 'Sync cancelled' : 'GitHub request failed';

export async function runSync(ctx: Ctx, runId: string, logins: string[], from: Date, to: Date, signal: AbortSignal, extra?: { from: Date; to: Date }): Promise<void> {
  const warnings: { login: string; reason: string }[] = [];
  let truncated = false;
  let fatal: string | undefined;
  const allWeeks = [...new Set([...weekStarts(from, to), ...(extra ? weekStarts(extra.from, extra.to) : [])].map(isoDate))];
  const queue = [...logins];
  const worker = async (): Promise<void> => {
    for (let login = queue.shift(); login !== undefined && !fatal; login = queue.shift()) {
      try {
        const need = staleKeys(ctx, login, [...allWeeks, 'open']);
        for (const w of windows(need.filter((k) => k !== 'open'))) {
          const r = await ctx.source.fetchActivity(login, w.from, w.to, signal);
          signal.throwIfAborted();
          truncated ||= r.truncated;
          ctx.store.saveSlice(login, w.keys, r.items, ctx.now());
        }
        if (need.includes('open')) {
          const backlog = await ctx.source.fetchOpenBacklog(login, signal);
          signal.throwIfAborted();
          ctx.store.saveSlice(login, ['open'], backlog, ctx.now());
        }
      } catch (e) {
        if (signal.aborted) return;
        if (e instanceof GitHubAuthError || e instanceof GitHubRateLimitError) fatal = reason(e);
        else warnings.push({ login, reason: reason(e) });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, logins.length) }, worker));
  if (signal.aborted) return;
  if (fatal) warnings.unshift({ login: '*', reason: fatal });
  ctx.store.finishRun(runId, fatal ? 'failed' : 'done', warnings, truncated, ctx.now());
}

export function syncRoutes(app: FastifyInstance, ctx: Ctx): void {
  app.post('/api/sync', async (req, reply) => {
    const body = bodySchema.parse(req.body);
    const team = ctx.store.getTeam(body.team);
    if (!team) return reply.code(404).send({ error: 'Team not found' });
    const now = ctx.now();
    const end = addWeeks(weekStart(now), 1);
    const defaultFrom = weekStart(addDays(now, -90));
    const MAX_SPAN = (2 * 366 + 7) * 86_400_000;
    // A missing bound is derived from the given one so a single-bound request stays valid.
    const given = body.to ? addDays(parseDate(body.to), 1) : undefined;
    const reqFrom = body.from ? weekStart(parseDate(body.from)) : given ? weekStart(addDays(given, -90)) : defaultFrom;
    const reqTo = given ?? new Date(Math.min(end.getTime(), reqFrom.getTime() + MAX_SPAN));
    // Validate the request itself, before coalescing, so an in-flight run never masks a bad payload.
    if (reqTo <= reqFrom || reqTo.getTime() - reqFrom.getTime() > MAX_SPAN) return reply.code(400).send({ error: 'Invalid request' });
    const existing = ctx.registry.runningFor(team.id);
    reply.header('Retry-After', '2').code(202);
    if (existing) {
      // Join the in-flight run and queue a follow-up covering the widest requested range.
      ctx.registry.widen(team.id, reqFrom, reqTo);
      return { runId: existing };
    }
    const logins = team.members.map((m) => m.login).filter((l) => !isBot(l));
    const launch = (from: Date, to: Date): string => {
      const runId = ctx.store.startRun(team.id, ctx.now());
      ctx.registry.start(runId, team.id, async (signal) => {
        await runSync(ctx, runId, logins, from, to, signal, { from: defaultFrom, to: end });
        const next = signal.aborted ? undefined : ctx.registry.takeWidened(team.id);
        if (next) launch(next.from, next.to);
      });
      return runId;
    };
    return { runId: launch(reqFrom, reqTo) };
  });

  app.get('/api/sync/:runId', async (req, reply) => {
    const { runId } = z.object({ runId: z.string().max(64) }).parse(req.params);
    const run = ctx.store.getRun(runId);
    if (!run) return reply.code(404).send({ error: 'Run not found' });
    const team = ctx.store.getTeam(run.teamId);
    const logins = team?.members.map((m) => m.login) ?? [];
    return { ...envelope(ctx, run.teamId, logins, []), warnings: run.warnings, truncated: run.truncated, status: run.status };
  });
}
