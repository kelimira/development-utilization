import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { rangeSchema } from '@dev-util/shared';
import type { Report } from '@dev-util/shared';
import { envelope, requiredKeys } from '../context.js';
import type { Ctx } from '../context.js';
import { liveSignals, sortSignals } from '../domain/insights.js';
import { isBot } from '../domain/metrics.js';
import { buildRoadmap, outlookOf } from '../domain/roadmap.js';
import { teamPlans } from '../domain/team.js';
import { addDays, addWeeks, isoDate, parseDate, weekStart, weekStarts } from '../domain/weeks.js';
import { buildReport } from '../domain/report.js';
import { reportCsv, safeFilename, toMarkdown } from '../domain/export.js';

const querySchema = z.object({
  team: z.string().min(1).max(64),
  from: z.string(),
  to: z.string(),
  format: z.enum(['json', 'csv', 'md']).default('json'),
  summary: z.enum(['0', '1']).default('1'),
});

export function reportRoutes(app: FastifyInstance, ctx: Ctx): void {
  app.get('/api/reports', async (req, reply) => {
    const q = querySchema.parse(req.query);
    const range = rangeSchema.parse({ from: q.from, to: q.to });
    const team = ctx.store.getTeam(q.team);
    if (!team) return reply.code(404).send({ error: 'Team not found' });
    const from = parseDate(range.from);
    const to = addDays(parseDate(range.to), 1);
    const members = team.members.filter((m) => !isBot(m.login));
    const logins = members.map((m) => m.login);
    const items = ctx.store.itemsFor(logins);
    const now = ctx.now();
    // Compare with the equal-length period just before, but only when every week of it has been synced.
    const prevRange = { from: new Date(from.getTime() - (to.getTime() - from.getTime())), to: from };
    const prevKeys = weekStarts(prevRange.from, prevRange.to).map(isoDate);
    const covered = logins.length > 0 && logins.every((l) => {
      const cov = ctx.store.coverage(l);
      return prevKeys.every((k) => cov.has(k));
    });
    const plans = teamPlans(items, logins, now);
    const roadmap = buildRoadmap(items.filter((i) => logins.includes(i.author) || i.assignees.some((a) => logins.includes(a))), plans, weekStart(now), addWeeks(weekStart(now), 12), 12, now);
    const risks = sortSignals(liveSignals(plans, now)).filter((s) => s.severity === 'high').slice(0, 8);
    const base = buildReport(team.name, members, items, { from, to }, ctx.config.holidays, q.summary === '1', { ...(covered ? { previous: prevRange } : {}), outlook: outlookOf(roadmap.groups), risks });
    const report: Report = { ...envelope(ctx, team.id, logins, requiredKeys(weekStarts(from, to), false)), ...base };
    const name = `${safeFilename(team.name)}-${range.from}-${range.to}`;
    if (q.format === 'csv') return reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="${name}.csv"`).send(reportCsv(report));
    if (q.format === 'md') return reply.header('content-type', 'text/markdown; charset=utf-8').header('content-disposition', `attachment; filename="${name}.md"`).send(toMarkdown(report));
    return report;
  });
}
