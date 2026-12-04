import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { dateSchema } from '@dev-util/shared';
import type { Breakdown, DeveloperWeek, Trend, WeekKpis, WeekView, WorkItem } from '@dev-util/shared';
import { envelope, requiredKeys } from '../context.js';
import type { Ctx } from '../context.js';
import { allocate, mergeAllocations, roundAllocation } from '../domain/allocation.js';
import { initiativeOf } from '../domain/initiative.js';
import { liveSignals, shortDate, sortSignals, weekSignals } from '../domain/insights.js';
import { activeDays, buildFingerprint, computeMetrics, isBot } from '../domain/metrics.js';
import { lastWeekItems } from '../domain/plan.js';
import { totals } from '../domain/report.js';
import { teamPlans, weeklyShipped } from '../domain/team.js';
import { addWeeks, isoDate, parseDate, weekStart } from '../domain/weeks.js';

export const querySchema = z.object({ team: z.string().min(1).max(64), weekOf: dateSchema.optional() });
const TREND_WEEKS = 9;
const round1 = (n: number): number => Math.round(n * 10) / 10;
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

function trend(series: (number | null)[]): Trend {
  const before = series.slice(0, -1).filter((x): x is number => x != null);
  return { current: series[series.length - 1] ?? null, baseline: before.length === 0 ? null : round1(before.reduce((a, b) => a + b, 0) / before.length), series };
}

/** One plain sentence or two about a developer's week, built only from counted facts. */
export function narrate(lw: DeveloperWeek['lastWeek']): string {
  const done = lw.completed;
  const parts: string[] = [];
  if (done.length === 0) parts.push('Nothing finished.');
  else {
    const b: Breakdown = { feature: 0, bug: 0, chore: 0 };
    for (const i of done) b[i.workType]++;
    const mix = [b.feature && plural(b.feature, 'feature'), b.bug && plural(b.bug, 'bug'), b.chore && plural(b.chore, 'chore')].filter(Boolean).join(', ');
    const counts = new Map<string, { n: number; repo: boolean }>();
    for (const i of done) {
      const init = initiativeOf(i);
      const cur = counts.get(init.key) ?? { n: 0, repo: init.kind === 'repo' };
      cur.n++;
      counts.set(init.key, cur);
    }
    const top = [...counts.entries()].sort((a, c) => c[1].n - a[1].n)[0];
    const focus = top && top[1].n >= 2 && top[1].n / done.length >= 0.5 ? `, mostly ${top[1].repo ? 'in' : 'on'} ${top[0]}` : '';
    parts.push(`Finished ${plural(done.length, 'item')} (${mix})${focus}.`);
  }
  if (lw.reviews.length > 0) parts.push(`Reviewed ${plural(lw.reviews.length, 'pull request')}.`);
  if (lw.inProgress.length > 0) parts.push(`${plural(lw.inProgress.length, 'item')} still in progress.`);
  if (done.length === 0 && lw.reviews.length === 0 && lw.inProgress.length === 0) return 'No GitHub activity.';
  return parts.join(' ');
}

export function weekRoutes(app: FastifyInstance, ctx: Ctx): void {
  app.get('/api/weeks', async (req, reply): Promise<WeekView | undefined> => {
    const q = querySchema.parse(req.query);
    const team = ctx.store.getTeam(q.team);
    if (!team) {
      await reply.code(404).send({ error: 'Team not found' });
      return undefined;
    }
    const now = ctx.now();
    const w = weekStart(q.weekOf ? parseDate(q.weekOf) : now);
    const prev = addWeeks(w, -1);
    const members = team.members.filter((m) => !isBot(m.login));
    const logins = members.map((m) => m.login);
    const items = ctx.store.itemsFor(logins);
    const range = { from: prev, to: w };
    const live = w.getTime() === weekStart(now).getTime();
    const openAllowed = w.getTime() <= weekStart(now).getTime();
    const holidays = ctx.config.holidays;
    const plans = teamPlans(items, logins, now);
    const signals = sortSignals([...(live ? liveSignals(plans, now) : []), ...weekSignals(items, logins, range, new Map(members.map((m) => [m.login, m.availabilityPct])))]);
    const developers: DeveloperWeek[] = members.map((m, idx) => {
      const mine: WorkItem[] = items.filter((i) => i.author === m.login || i.assignees.includes(m.login) || i.events.some((e) => e.actor === m.login));
      const history = Array.from({ length: 8 }, (_, k) => buildFingerprint(mine, m.login, addWeeks(w, k - 8)));
      const opts = { holidays, availabilityPct: m.availabilityPct };
      const lastWeek = { ...lastWeekItems(mine, m.login, range), metrics: computeMetrics(mine, m.login, range, opts) };
      const plan = plans[idx]!;
      return {
        login: m.login,
        availabilityPct: m.availabilityPct,
        narrative: narrate(lastWeek),
        lastWeek,
        thisWeek: plan.plan,
        load: plan.load,
        shippedTrend: weeklyShipped(mine, m.login, w, TREND_WEEKS),
        allocation: roundAllocation(allocate(mine, m.login, range, opts)),
        fingerprint: history[7] as DeveloperWeek['fingerprint'],
        fingerprintHistory: history,
        weekendActivity: activeDays(mine, m.login, range).weekend,
        signals: signals.filter((s) => s.login === m.login),
      };
    });
    const perWeek = Array.from({ length: TREND_WEEKS }, (_, k) => {
      const from = addWeeks(w, k - TREND_WEEKS);
      return totals(members, items, { from, to: addWeeks(from, 1) }, holidays);
    });
    const kpis: WeekKpis = {
      shipped: trend(perWeek.map((x) => x.t.throughput)),
      utilization: trend(perWeek.map((x) => x.t.utilizationPct)),
      cycleP50: trend(perWeek.map((x) => x.t.cycleP50)),
      reviewHours: trend(perWeek.map((x) => x.t.reviewHours)),
      unplannedShare: trend(perWeek.map((x) => (x.t.throughput === 0 ? null : x.t.unplannedShare))),
    };
    const done = perWeek[TREND_WEEKS - 1]!.done;
    const breakdown: Breakdown = { feature: 0, bug: 0, chore: 0 };
    for (const i of done) breakdown[i.workType]++;
    const base = kpis.shipped.baseline;
    const diff = base == null ? 0 : Math.round(done.length - base);
    const when = live ? 'last week' : `in the week of ${shortDate(isoDate(prev))}`;
    const versus = base == null || base === 0 ? '' : diff === 0 ? `, in line with its 8-week average` : `, ${Math.abs(diff)} ${diff > 0 ? 'more' : 'fewer'} than its 8-week average of ${Math.round(base)}`;
    const urgent = signals.filter((s) => s.severity === 'high').length;
    const headline = `${team.name} finished ${plural(done.length, 'item')} ${when}${versus}.${live ? (urgent > 0 ? ` ${plural(urgent, 'item needs', 'items need')} action now.` : ' Nothing is blocked or slipping.') : ''}`;
    return {
      ...envelope(ctx, team.id, logins, requiredKeys([prev, w], openAllowed)),
      weekStart: isoDate(w),
      team: team.name,
      live,
      headline,
      breakdown,
      kpis,
      allocation: mergeAllocations(developers.map((d) => d.allocation)),
      signals,
      developers,
    };
  });
}
