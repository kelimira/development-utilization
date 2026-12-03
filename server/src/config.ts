import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { LOGIN_RE } from '@dev-util/shared';

const bool = (d: string) => z.string().default(d).transform((v) => v === '1' || v.toLowerCase() === 'true');

const HASH_RE = /^scrypt\$\d+\$\d+\$\d+\$[0-9a-f]+\$[0-9a-f]+$/i;

const schema = z
  .object({
    DATA_SOURCE: z.enum(['github', 'fixture']).default('github'),
    GITHUB_TOKEN: z.string().optional(),
    GITHUB_ORGS: z.string().default(''),
    GITHUB_TARGET_FIELD: z.string().default('Target date'),
    // validated in superRefine so every config problem is reported together
    APP_PASSWORD_HASH: z.string().default('').transform((v) => v.trim().replace(/^APP_PASSWORD_HASH=/, '').replace(/^(['"])(.*)\1$/, '$2').trim()),
    DB_PATH: z.string().default('data.db'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    HOLIDAYS: z.string().default(''),
    TRUST_PROXY: bool('0'),
    SEED_DEMO_TEAMS: bool('1'),
    FIXTURE_NOW: z.string().optional(),
    NODE_ENV: z.string().default('development'),
  })
  .superRefine((e, ctx) => {
    if (!HASH_RE.test(e.APP_PASSWORD_HASH)) ctx.addIssue({ code: 'custom', path: ['APP_PASSWORD_HASH'], message: 'must be scrypt$N$r$p$saltHex$hashHex; run "npm --silent run hash-password" and set APP_PASSWORD_HASH in .env (single-quoted)' });
    if (e.DATA_SOURCE === 'github') {
      if (!e.GITHUB_TOKEN) ctx.addIssue({ code: 'custom', path: ['GITHUB_TOKEN'], message: 'GITHUB_TOKEN is required when DATA_SOURCE=github' });
      if (splitCsv(e.GITHUB_ORGS).length === 0) ctx.addIssue({ code: 'custom', path: ['GITHUB_ORGS'], message: 'at least one org is required' });
    }
    for (const o of splitCsv(e.GITHUB_ORGS)) if (!LOGIN_RE.test(o)) ctx.addIssue({ code: 'custom', path: ['GITHUB_ORGS'], message: 'invalid org name' });
    for (const h of splitCsv(e.HOLIDAYS)) if (!/^\d{4}-\d{2}-\d{2}$/.test(h)) ctx.addIssue({ code: 'custom', path: ['HOLIDAYS'], message: 'invalid holiday date' });
    if (e.FIXTURE_NOW && (e.DATA_SOURCE !== 'fixture' || Number.isNaN(Date.parse(e.FIXTURE_NOW)))) ctx.addIssue({ code: 'custom', path: ['FIXTURE_NOW'], message: 'FIXTURE_NOW is fixture-only and must be a valid date' });
  });

const splitCsv = (s: string): string[] => s.split(',').map((x) => x.trim()).filter(Boolean);

export type Config = {
  dataSource: 'github' | 'fixture';
  githubToken: string | undefined;
  orgs: string[];
  targetField: string;
  passwordHash: string;
  dbPath: string;
  port: number;
  holidays: ReadonlySet<string>;
  trustProxy: boolean;
  seedDemoTeams: boolean;
  fixtureNow: Date | undefined;
  production: boolean;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const r = schema.safeParse(env);
  if (!r.success) throw new Error(`Invalid configuration: ${r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  const e = r.data;
  return {
    dataSource: e.DATA_SOURCE,
    githubToken: e.GITHUB_TOKEN,
    orgs: splitCsv(e.GITHUB_ORGS),
    targetField: e.GITHUB_TARGET_FIELD,
    passwordHash: e.APP_PASSWORD_HASH,
    dbPath: e.DB_PATH,
    port: e.PORT,
    holidays: new Set(splitCsv(e.HOLIDAYS)),
    trustProxy: e.TRUST_PROXY,
    seedDemoTeams: e.SEED_DEMO_TEAMS,
    fixtureNow: e.FIXTURE_NOW ? new Date(e.FIXTURE_NOW) : undefined,
    production: e.NODE_ENV === 'production',
  };
}

/** Loads .env from cwd and the repo root into process.env (existing vars win). CLI entrypoint only. */
export function loadEnvFiles(): void {
  for (const f of new Set([resolve(process.cwd(), '.env'), fileURLToPath(new URL('../../.env', import.meta.url))])) if (existsSync(f)) process.loadEnvFile(f);
}
