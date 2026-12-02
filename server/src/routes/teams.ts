import type { FastifyInstance } from 'fastify';
import { teamInputSchema } from '@dev-util/shared';
import type { Ctx } from '../context.js';

export function teamRoutes(app: FastifyInstance, ctx: Ctx): void {
  const id = (p: unknown): string => String((p as { id?: string }).id ?? '').slice(0, 64);

  app.get('/api/teams', async () => ctx.store.listTeams());

  app.post('/api/teams', async (req, reply) => {
    const input = teamInputSchema.parse(req.body);
    return reply.code(201).send(ctx.store.createTeam(input, ctx.now()));
  });

  app.get('/api/teams/:id', async (req, reply) => ctx.store.getTeam(id(req.params)) ?? reply.code(404).send({ error: 'Team not found' }));

  app.put('/api/teams/:id', async (req, reply) => {
    const input = teamInputSchema.parse(req.body);
    const tid = id(req.params);
    return ctx.store.updateTeam(tid, input) ? { id: tid, ...input } : reply.code(404).send({ error: 'Team not found' });
  });

  app.delete('/api/teams/:id', async (req, reply) => (ctx.store.deleteTeam(id(req.params)) ? reply.code(204).send() : reply.code(404).send({ error: 'Team not found' })));
}
