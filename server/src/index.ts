import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { Sessions } from './auth.js';
import { loadConfig, loadEnvFiles } from './config.js';
import type { Config } from './config.js';
import type { Ctx } from './context.js';
import { openDb, Store } from './db.js';
import { addWeeks, isoDate, weekStart, weekStarts } from './domain/weeks.js';
import { FixtureSource, DEMO_TEAMS } from './github/fixture.js';
import { GraphQLSource } from './github/graphql.js';
import type { GitHubSource } from './github/source.js';
import { LoginLimiter } from './ratelimit.js';
import { authRoutes, COOKIE } from './routes/auth.js';
import { reportRoutes } from './routes/reports.js';
import { roadmapRoutes } from './routes/roadmap.js';
import { syncRoutes } from './routes/sync.js';
import { teamRoutes } from './routes/teams.js';
import { weekRoutes } from './routes/weeks.js';
import { SyncRegistry } from './syncRegistry.js';

export type AppOpts = { config: Config; source?: GitHubSource; now?: () => Date; logger?: boolean };
export type App = FastifyInstance & { ctx: Ctx; sessions: Sessions };

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export async function buildApp(opts: AppOpts): Promise<App> {
  const { config } = opts;
  const now = opts.now ?? (() => config.fixtureNow ?? new Date());
  const db = openDb(config.dbPath);
  db.exec("UPDATE sync_runs SET status = 'failed', finished_at = started_at WHERE status = 'running'");
  const store = new Store(db);
  const source = opts.source ?? (config.dataSource === 'fixture' ? new FixtureSource(now) : new GraphQLSource({ token: config.githubToken ?? '', orgs: config.orgs, targetField: config.targetField }));
  const registry = new SyncRegistry();
  const ctx: Ctx = { config, store, source, registry, now };
  const sessions = new Sessions(db, () => Date.now());
  const limiter = new LoginLimiter(() => Date.now());
  sessions.purge();
  const purgeTimer = setInterval(() => sessions.purge(), 3_600_000);
  purgeTimer.unref();

  const app = Fastify({
    trustProxy: config.trustProxy,
    logger: opts.logger ? { redact: ['req.headers.cookie', 'req.headers.authorization'] } : false,
  }) as unknown as App;

  // shortcut: no TLS here, so drop HSTS and upgrade-insecure-requests (they break plain-HTTP LAN access); re-enable behind an HTTPS proxy
  await app.register(helmet, { hsts: false, contentSecurityPolicy: { useDefaults: true, directives: { upgradeInsecureRequests: null } } });
  await app.register(cookie);

  app.addHook('onRequest', async (req, reply) => {
    if (!req.url.startsWith('/api/')) return;
    if (MUTATING.has(req.method)) {
      const origin = req.headers.origin;
      const bad = !req.headers['x-requested-with'] || (origin !== undefined && safeHost(origin) !== req.headers.host);
      if (bad) return reply.code(403).send({ error: 'Forbidden' });
    }
    if (req.url.startsWith('/api/auth/')) return;
    if (!sessions.validate(req.cookies[COOKIE])) return reply.code(401).send({ error: 'Unauthorized' });
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: 'Invalid request' });
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) return reply.code(status).send({ error: 'Invalid request' });
    req.log.error({ msg: 'request failed', name: err instanceof Error ? err.name : 'unknown' });
    return reply.code(500).send({ error: 'Internal error' });
  });

  app.get('/healthz', async () => ({ ok: true }));
  authRoutes(app, { config, sessions, limiter, now });
  teamRoutes(app, ctx);
  weekRoutes(app, ctx);
  reportRoutes(app, ctx);
  roadmapRoutes(app, ctx);
  syncRoutes(app, ctx);

  const dist = fileURLToPath(new URL('../../web/dist', import.meta.url));
  if (existsSync(dist)) await app.register(fastifyStatic, { root: dist });

  app.addHook('onClose', async () => {
    clearInterval(purgeTimer);
    await registry.shutdown();
    db.close();
  });

  if (config.dataSource === 'fixture') await seedFixture(ctx);
  app.ctx = ctx;
  app.sessions = sessions;
  return app;
}

function safeHost(origin: string): string | undefined {
  try {
    return new URL(origin).host;
  } catch {
    return undefined;
  }
}

/** Fills the cache from FixtureSource so every GET route is populated offline. */
export async function seedFixture(ctx: Ctx): Promise<void> {
  const { store, source, config } = ctx;
  const now = ctx.now();
  const end = addWeeks(weekStart(now), 1);
  const from = addWeeks(weekStart(now), -12);
  const weeks = weekStarts(from, end).map(isoDate);
  if (config.seedDemoTeams && store.listTeams().length === 0) for (const t of DEMO_TEAMS) store.createTeam(t, now);
  for (const login of new Set(store.listTeams().flatMap((t) => t.members.map((m) => m.login)))) {
    if (store.coverage(login).has('open')) continue;
    const r = await source.fetchActivity(login, from, end);
    store.saveSlice(login, weeks, r.items, now);
    store.saveSlice(login, ['open'], await source.fetchOpenBacklog(login), now);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  loadEnvFiles();
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    process.stderr.write(`${(err as Error).message}\n`);
    process.exit(1);
  }
  const app = await buildApp({ config, logger: true });
  const stop = (): void => void app.close().then(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  await app.listen({ port: config.port, host: process.env.HOST ?? '0.0.0.0' });
}
