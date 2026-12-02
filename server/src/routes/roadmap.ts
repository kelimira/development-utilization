import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { dateSchema } from '@dev-util/shared';
import type { Roadmap } from '@dev-util/shared';
import { envelope, requiredKeys } from '../context.js';
import type { Ctx } from '../context.js';
import { completionAt, isBot } from '../domain/metrics.js';
import { buildRoadmap } from '../domain/roadmap.js';
import { addDays, addWeeks, parseDate, weekStart, weekStarts } from '../domain/weeks.js';
import { samplesFor } from './weeks.js';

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
    const from = q.from ? parseDate(q.from) : weekStart(now);
    const to = q.to ? addDays(parseDate(q.to), 1) : addWeeks(from, q.horizonWeeks);
    if (to <= from || to.getTime() - from.getTime() > 2 * 366 * 86_400_000) return reply.code(400).send({ error: 'Invalid request' });
    const logins = team.members.filter((m) => !isBot(m.login)).map((m) => m.login);
    const all = ctx.store.itemsFor(logins);
    const inScope = all.filter((i) => {
      const done = completionAt(i);
      const mine = logins.includes(i.author) || i.assignees.some((a) => logins.includes(a));
      return mine && (done == null ? i.state === 'open' : Date.parse(done) >= from.getTime() && Date.parse(done) < to.getTime());
    });
    const owner = (i: (typeof all)[number]): string => i.assignees.find((a) => logins.includes(a)) ?? i.author;
    const base = buildRoadmap(inScope, (i) => samplesFor(all, owner(i), now, new Set(logins)), from, addDays(to, -1), q.horizonWeeks, now);
    const body: Roadmap = { ...envelope(ctx, team.id, logins, requiredKeys(weekStarts(from, to), true)), ...base };
    return body;
  });
}
