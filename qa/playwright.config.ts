import { scryptSync } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

export const PASSWORD = 'qa-password-1234';
const salt = Buffer.from('00112233445566778899aabbccddeeff', 'hex');
const hash = `scrypt$16384$8$1$${salt.toString('hex')}$${scryptSync(PASSWORD, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex')}`;
const dir = join(tmpdir(), `devutil-qa-${process.pid}`);
const env = { DATA_SOURCE: 'fixture', APP_PASSWORD_HASH: hash, FIXTURE_NOW: '2026-12-02T12:00:00Z', HOST: '127.0.0.1' };

export default defineConfig({
  testDir: '.',
  testMatch: 'ui.spec.ts',
  workers: 1,
  globalSetup: './global-setup.ts',
  use: { baseURL: 'http://127.0.0.1:3100', viewport: { width: 1280, height: 900 }, timezoneId: 'America/New_York' },
  webServer: [
    { command: 'node --import tsx src/index.ts', cwd: '../server', gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 }, url: 'http://127.0.0.1:3100/healthz', env: { ...env, PORT: '3100', DB_PATH: join(dir, 'main.db') }, reuseExistingServer: false },
    { command: 'node --import tsx src/index.ts', cwd: '../server', gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 }, url: 'http://127.0.0.1:3101/healthz', env: { ...env, PORT: '3101', DB_PATH: join(dir, 'empty.db'), SEED_DEMO_TEAMS: '0' }, reuseExistingServer: false },
  ],
});
