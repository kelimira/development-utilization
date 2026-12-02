import '@fastify/cookie';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { verifyPassword } from '../auth.js';
import type { Sessions } from '../auth.js';
import type { Config } from '../config.js';
import type { LoginLimiter } from '../ratelimit.js';

export const COOKIE = 'sid';
const body = z.object({ password: z.string().min(1).max(256) });

export function authRoutes(app: FastifyInstance, deps: { config: Config; sessions: Sessions; limiter: LoginLimiter; now: () => Date }): void {
  const opts = { httpOnly: true, sameSite: 'strict', path: '/', secure: deps.config.production } as const;

  app.post('/api/auth/login', async (req, reply) => {
    if (!deps.limiter.allow(req.ip)) return reply.code(429).header('Retry-After', '60').send({ error: 'Too many attempts' });
    const parsed = body.safeParse(req.body);
    if (!parsed.success || !(await verifyPassword(parsed.data.password, deps.config.passwordHash))) {
      deps.limiter.recordFailure();
      return reply.code(401).send({ error: 'Invalid credentials' });
    }
    const old = req.cookies[COOKIE];
    if (old) deps.sessions.destroy(old);
    return reply.setCookie(COOKIE, deps.sessions.create(), opts).send({ ok: true });
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const t = req.cookies[COOKIE];
    if (t) deps.sessions.destroy(t);
    return reply.clearCookie(COOKIE, opts).send({ ok: true });
  });

  app.get('/api/auth/me', async (req, reply) => (deps.sessions.validate(req.cookies[COOKIE]) ? { authenticated: true, now: deps.now().toISOString() } : reply.code(401).send({ error: 'Unauthorized' })));
}
