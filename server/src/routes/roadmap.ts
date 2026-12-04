import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { dateSchema } from '@dev-util/shared';
import type { Roadmap } from '@dev-util/shared';
import { envelope, requiredKeys } from '../context.js';
import type { Ctx } from '../context.js';
import { isBot } from '../domain/metrics.js';
import { buildRoadmap } from '../domain/roadmap.js';
import { addDays, addWeeks, parseDate, weekStart, weekStarts } from '../domain/weeks.js';
import { teamPlans } from '../domain/team.js';

const querySchema = z.object({
  team: z.string().min(1).max(64),
  from: dateSchema.optional(),
  to: dateSchema.optional(),
  horizonWeeks: z.coerce.number().int().min(1).max(104).default(12),
});

export function roadmapRoutes(app: FastifyInstance, ctx: Ctx): void {
  app.get('/api/roadmap', async (req, reply) => {
    const q = querySchema.parse(req.query);
    const team = ctx.store.getTeam(q.team);
    if (!team) return reply.code(404).send({ error: 'Team not found' });
    const now = ctx.now();
    // The window opens four weeks back so recently finished work gives the forecast some context.
    const from = q.from ? parseDate(q.from) : addWeeks(weekStart(now), -4);
    const to = q.to ? addDays(parseDate(q.to), 1) : addWeeks(weekStart(now), q.horizonWeeks);
    if (to <= from || to.getTime() - from.getTime() > 2 * 366 * 86_400_000) return reply.code(400).send({ error: 'Invalid request' });
    const logins = team.members.filter((m) => !isBot(m.login)).map((m) => m.login);
    const all = ctx.store.itemsFor(logins);
    const inScope = all.filter((i) => logins.includes(i.author) || i.assignees.some((a) => logins.includes(a)));
    const base = buildRoadmap(inScope, teamPlans(all, logins, now), from, addDays(to, -1), q.horizonWeeks, now);
    const body: Roadmap = { ...envelope(ctx, team.id, logins, requiredKeys(weekStarts(from, to), true)), ...base };
    return body;
  });
}
