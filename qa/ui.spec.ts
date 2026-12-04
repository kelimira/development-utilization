import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { STATE } from './global-setup';
import { PASSWORD } from './playwright.config';

const shotDir = fileURLToPath(new URL('./screenshots', import.meta.url));
mkdirSync(shotDir, { recursive: true });
const shot = (name: string): string => `${shotDir}/${name}.png`;
const external: string[] = [];
const consoleErrors: string[] = [];
const isLocal = (url: URL): boolean => ['127.0.0.1', 'localhost'].includes(url.hostname);

test.beforeEach(async ({ page }) => {
  await page.route((url) => !isLocal(url), (route) => {
    external.push(route.request().url());
    return route.abort();
  });
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });
});
test.afterEach(() => {
  expect(external).toEqual([]);
});

async function signIn(page: Page, base = ''): Promise<void> {
  await page.goto(`${base}/`);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Development utilization', exact: true })).toBeVisible();
}
/** The login limiter allows 5 attempts a minute, so sign in once and reuse the session. */
async function open(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Development utilization', exact: true })).toBeVisible();
}
const noAxe = async (page: Page): Promise<void> => {
  const found = (await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
  expect(found).toEqual([]);
};
const nav = (page: Page, name: string) => page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name });

test('login screen', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await noAxe(page);
  await page.screenshot({ path: shot('login') });
});

test.describe('session', () => {
test.use({ storageState: STATE });

test('briefing: headline, attention list, allocation, developer rows and drawer', async ({ page }) => {
  await open(page);
  await expect(page.getByTestId('week-headline')).toContainText(/Platform finished \d+ items last week/);
  // Browser runs in America/New_York: the Monday must still render as its UTC date.
  await expect(page.getByTestId('week-label')).toContainText('week of Nov 30');
  await expect(page.getByTestId('week-kpis').getByTestId('kpi')).toHaveCount(5);
  const signals = page.getByTestId('signals').first();
  await expect(signals.getByText('Act now').first()).toBeVisible();
  await expect(signals.getByRole('link').first()).toHaveAttribute('href', /^https:\/\/github\.com\//);
  await expect(page.getByTestId('allocation-bar').first()).toHaveText(/Features\s*\d+%/);
  const rows = page.getByTestId('developer-row');
  await expect(rows).toHaveCount(4);
  await expect(rows.first()).toContainText(/Finished \d+ items/);
  await expect(rows.first().getByText('feature').first()).toBeVisible();
  await expect(page.getByTestId('week-table').getByText(/On track|At risk|Off track/).first()).toBeVisible();
  await noAxe(page);
  await page.screenshot({ path: shot('week-view'), fullPage: true });

  const fp = page.getByTestId('flow-fingerprint').first();
  await expect(fp).toHaveAttribute('aria-label', /shipped|building|idle/);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--success').trim())).not.toBe('');

  await page.getByRole('button', { name: /Open details for/ }).first().click();
  const drawer = page.getByTestId('developer-drawer');
  await expect(drawer).toBeVisible();
  await expect(drawer.getByTestId('fingerprint-history')).toBeVisible();
  await noAxe(page);
  await drawer.screenshot({ path: shot('developer-drawer') });
  await drawer.getByRole('tab', { name: /Queue/ }).click();
  await expect(drawer.getByTestId('plan-list').getByTestId('finish').first()).toContainText(/Dec \d+/);
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await rows.last().getByRole('button', { name: /flag/ }).click();
  await expect(drawer.getByTestId('signals')).toBeVisible();
  await page.keyboard.press('Escape');
});

test('previous week drops live signals and next week is disabled on the current week', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('button', { name: 'Next week' })).toBeDisabled();
  await page.getByRole('button', { name: 'Previous week' }).click();
  await expect(page.getByTestId('week-label')).toContainText('week of Nov 23');
  await expect(page.getByTestId('week-headline')).toContainText('in the week of Nov 16');
  await expect(page.getByRole('heading', { name: /Flagged for that week/ })).toBeVisible();
});

test('plan rows keep the forecast beside the item title', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page);
  const rows = page.getByTestId('week-table').locator('.plan-row');
  await expect(rows.first()).toBeVisible();
  // Real GitHub titles are long; the fixture's are not. Lengthen them so the row must wrap.
  await rows.evaluateAll((els) =>
    els.forEach((el) => {
      const t = el.querySelector('.item-link');
      if (t) t.prepend(' and a very long item title that keeps going '.repeat(4));
    }),
  );
  const n = await rows.count();
  let checked = 0;
  for (let i = 0; i < n; i++) {
    const row = rows.nth(i);
    const title = await row.locator(':scope > *').first().boundingBox();
    const pill = await row.locator(':scope > *').last().boundingBox();
    if (!title || !pill) continue;
    expect(pill.x, `row ${i}`).toBeGreaterThanOrEqual(title.x + title.width - 1);
    checked++;
  }
  expect(checked).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await page.getByTestId('week-table').screenshot({ path: shot('plan-row-pill') });
});

test('teams editor and empty state', async ({ page, browser }) => {
  await open(page);
  await nav(page, 'Teams').click();
  await page.getByRole('button', { name: 'Edit Platform' }).click();
  await expect(page.getByTestId('team-editor')).toBeVisible();
  await noAxe(page);
  await page.getByTestId('team-editor').screenshot({ path: shot('teams') });
  const empty = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await empty.route((url) => !isLocal(url), (r) => r.abort());
  await signIn(empty, 'http://127.0.0.1:3101');
  await nav(empty, 'Teams').click();
  await expect(empty.getByText('New team')).toBeVisible();
  await empty.screenshot({ path: shot('teams-empty') });
  await empty.close();
});

test('report: narrative, comparison, charts, outlook, manager detail, print and exports', async ({ page }) => {
  await open(page);
  await nav(page, 'Reports').click();
  const report = page.getByTestId('report');
  await expect(report).toBeVisible();
  await expect(report.getByText(/Nov 2, 2026 to Nov 29, 2026/)).toBeVisible();
  await expect(report.getByText(/Compared with the Oct 5 to Nov 1 period/)).toBeVisible();
  await expect(report.getByTestId('highlights').locator('li').first()).toContainText(/than the previous period|level with/);
  await expect(report.getByTestId('weekly-columns').locator('.col')).toHaveCount(4);
  await expect(report.getByTestId('outlook')).toContainText('Compliance audit');
  await expect(report.getByTestId('initiative-table')).toBeVisible();
  await expect(page.getByTestId('individuals')).toHaveCount(0);
  await noAxe(page);
  await page.screenshot({ path: shot('report'), fullPage: true });
  await page.getByRole('button', { name: 'Last 12 weeks' }).click();
  await expect(report.getByText(/No comparison/)).toBeVisible();
  await expect(report.getByTestId('weekly-columns').locator('.col')).toHaveCount(12);
  await page.getByRole('button', { name: 'Manager detail' }).click();
  await expect(page.getByTestId('individuals')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download CSV' })).toHaveAttribute('href', /format=csv/);
  await page.emulateMedia({ media: 'print' });
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  await page.screenshot({ path: shot('report-print'), fullPage: true });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(page.locator('html')).toHaveClass(/dark/);
});

test('roadmap: initiatives with forecast, slip and open items', async ({ page }) => {
  await open(page);
  await nav(page, 'Roadmap').click();
  const g = page.getByTestId('gantt');
  await expect(g).toBeVisible();
  await expect(page.getByTestId('roadmap-headline')).toContainText('forecast to miss');
  const audit = g.getByTestId('roadmap-group').filter({ hasText: 'Compliance audit' });
  await expect(audit).toContainText('Off track');
  await expect(audit).toContainText(/\d+ days after the due date/);
  await expect(audit).toContainText(/\d+ of \d+ done/);
  await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)));
  for (const status of ['Done', 'On track', 'At risk', 'Off track']) await expect(g.getByText(status, { exact: true }).first()).toBeVisible();
  await expect(g.getByRole('heading', { name: /Outside any initiative/ })).toBeVisible();
  await noAxe(page);
  await page.screenshot({ path: shot('roadmap'), fullPage: true });
});

test('error states for 502 and 500 with retry', async ({ page }) => {
  await open(page);
  for (const status of [502, 500]) {
    await page.route('**/api/weeks**', (r) => r.fulfill({ status, contentType: 'application/json', body: '{"error":"x"}' }));
    await nav(page, 'Reports').click();
    await nav(page, 'Briefing').click();
    await expect(page.getByRole('alert')).toContainText('could not be loaded');
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
    if (status === 502) await page.screenshot({ path: shot('error-state') });
    await page.unroute('**/api/weeks**');
  }
});

test('stale sync banner triggers a sync', async ({ page }) => {
  await open(page);
  await page.route('**/api/weeks**', async (r) => {
    const res = await r.fetch();
    const body = await res.json();
    await r.fulfill({ response: res, json: { ...body, sync: { lastSyncedAt: '2026-11-01T00:00:00Z', stale: true } } });
  });
  await nav(page, 'Reports').click();
  await nav(page, 'Briefing').click();
  const banner = page.getByTestId('sync-banner');
  await expect(banner).toContainText('Data is out of date');
  await banner.screenshot({ path: shot('stale-sync') });
  const post = page.waitForRequest((q) => q.url().endsWith('/api/sync') && q.method() === 'POST');
  await page.getByRole('button', { name: 'Sync now' }).click();
  const body = (await post).postDataJSON() as Record<string, unknown>;
  expect(body.team).toBeTruthy();
});

test('mobile 390px layout has no horizontal overflow or a11y violations', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await noAxe(page);
  for (const tab of ['Roadmap', 'Reports']) {
    await nav(page, tab).click();
    await expect(page.locator('.headline')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), tab).toBe(true);
  }
});

test('no unexpected console errors', () => {
  expect(consoleErrors.filter((e) => !/status of (500|502)|Failed to load resource/.test(e))).toEqual([]);
});
});
