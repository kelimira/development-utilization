import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { dateSchema } from '@dev-util/shared';
import type { DeveloperWeek, WeekView, WorkItem } from '@dev-util/shared';
import { envelope, requiredKeys } from '../context.js';
import type { Ctx } from '../context.js';
import { forecastFinish } from '../domain/forecast.js';
import type { Samples } from '../domain/forecast.js';
import { activeDays, buildFingerprint, computeMetrics, cycleDays, isBot } from '../domain/metrics.js';
import { buildPlan, lastWeekItems } from '../domain/plan.js';
import { addWeeks, isoDate, parseDate, weekStart } from '../domain/weeks.js';

export const querySchema = z.object({ team: z.string().min(1).max(64), weekOf: dateSchema.optional() });
const DAY = 86_400_000;

export function samplesFor(items: WorkItem[], login: string, today: Date, team?: ReadonlySet<string>): Samples {
  const since = today.getTime() - 90 * DAY;
  const merged = items.filter((i) => i.kind === 'pr' && i.mergedAt && Date.parse(i.mergedAt) >= since && Date.parse(i.mergedAt) <= today.getTime());
  const days = (xs: WorkItem[]): number[] => xs.map(cycleDays).filter((x): x is number => x != null);
  return { own: days(merged.filter((i) => i.author === login)), team: days(merged.filter((i) => !isBot(i.author) && (!team || team.has(i.author)))) };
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
    const teamLogins = new Set(logins);
    const items = ctx.store.itemsFor(logins);
    const range = { from: prev, to: w };
    const openAllowed = w.getTime() <= weekStart(now).getTime();
    const developers: DeveloperWeek[] = members.map((m) => {
      const mine = items.filter((i) => i.author === m.login || i.assignees.includes(m.login) || i.events.some((e) => e.actor === m.login));
      const history = Array.from({ length: 8 }, (_, k) => buildFingerprint(mine, m.login, addWeeks(w, k - 8)));
      return {
        login: m.login,
        lastWeek: { ...lastWeekItems(mine, m.login, range), metrics: computeMetrics(mine, m.login, range, { holidays: ctx.config.holidays, availabilityPct: m.availabilityPct }) },
        thisWeek: buildPlan(items, m.login, now).map((item) => ({ item, expectedFinish: forecastFinish(item, samplesFor(items, m.login, now, teamLogins), now) })),
        fingerprint: history[7] as DeveloperWeek['fingerprint'],
        fingerprintHistory: history,
        weekendActivity: activeDays(mine, m.login, range).weekend,
      };
    });
    const keys = requiredKeys([prev, w], openAllowed);
    return { ...envelope(ctx, team.id, logins, keys), weekStart: isoDate(w), developers };
  });
}
