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

test('week view, drawer and fingerprint', async ({ page }) => {
  await open(page);
  const table = page.getByTestId('week-table');
  await expect(table).toBeVisible();
  await expect(page.getByText('Weeks run Mon-Sun UTC')).toBeVisible();
  // Browser runs in America/New_York: the Monday must still render as its UTC date.
  await expect(page.getByText(/Week of\s*Nov 30/)).toBeVisible();
  await expect(table.getByText('feature').first()).toBeVisible();
  await expect(table.getByText('bug').first()).toBeVisible();
  await noAxe(page);
  await table.screenshot({ path: shot('week-view') });

  const fp = page.getByTestId('flow-fingerprint').first();
  await expect(fp).toHaveAttribute('aria-label', /shipped|idle/);
  const bg = await fp.locator('.fp-cell').first().evaluate((el) => getComputedStyle(el).backgroundColor);
  const tokens = await page.evaluate(() => {
    const probe = document.createElement('span');
    return ['--success', '--info', '--warning', '--bg-3'].map((v) => {
      probe.style.backgroundColor = `var(${v})`;
      document.body.append(probe);
      const c = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return c;
    });
  });
  expect(tokens).toContain(bg);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--success').trim())).not.toBe('');
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('.sk-card') as Element).borderTopWidth)).not.toBe('0px');
  await fp.screenshot({ path: shot('flow-fingerprint') });

  await page.getByRole('button', { name: /Open details for/ }).first().click();
  const drawer = page.getByTestId('developer-drawer');
  await expect(drawer).toBeVisible();
  await expect(drawer.getByTestId('fingerprint-history')).toBeVisible();
  await noAxe(page);
  await drawer.screenshot({ path: shot('developer-drawer') });
  await drawer.getByRole('tab', { name: /This week/ }).click();
  await expect(drawer.getByTestId('plan-list')).toContainText(/forecast|milestone|target-field/);
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
});

test('plan rows keep the forecast pill beside the item title', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page);
  const rows = page.getByTestId('week-table').locator('.plan-row');
  await expect(rows.first()).toBeVisible();
  // Real GitHub titles are long; the fixture's are not. Lengthen them so the row must wrap.
  await rows.evaluateAll((els) =>
    els.forEach((el) => {
      const t = el.firstElementChild;
      if (t) t.append(' and a very long item title that keeps going '.repeat(4));
    }),
  );
  const n = await rows.count();
  let checked = 0;
  for (let i = 0; i < n; i++) {
    const row = rows.nth(i);
    if ((await row.locator(':scope > *').count()) < 2) continue;
    const title = await row.locator(':scope > *').first().boundingBox();
    const pill = await row.locator(':scope > *').last().boundingBox();
    if (!title || !pill) continue;
    // Pill must start to the right of the title block, not wrap above or below it.
    expect(pill.x, `row ${i}`).toBeGreaterThanOrEqual(title.x + 1);
    expect(pill.y + pill.height / 2, `row ${i}`).toBeGreaterThanOrEqual(title.y);
    expect(pill.y + pill.height / 2, `row ${i}`).toBeLessThanOrEqual(title.y + title.height);
    checked++;
  }
  expect(checked).toBeGreaterThan(0);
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

test('report, manager detail, print and exports', async ({ page }) => {
  await open(page);
  await nav(page, 'Reports').click();
  const report = page.getByTestId('report');
  await expect(report).toBeVisible();
  await expect(page.getByText(/Sep 7/).first()).toBeVisible();
  await expect(page.getByText(/Nov 29/).first()).toBeVisible();
  await expect(page.getByTestId('individuals')).toHaveCount(0);
  await noAxe(page);
  await report.screenshot({ path: shot('report') });
  await page.getByRole('button', { name: 'Manager detail' }).click();
  await expect(page.getByTestId('individuals')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download CSV' })).toHaveAttribute('href', /format=csv/);
  await page.emulateMedia({ media: 'print' });
  await page.screenshot({ path: shot('report-print'), fullPage: true });
});

test('roadmap gantt', async ({ page }) => {
  await open(page);
  await nav(page, 'Roadmap').click();
  const g = page.getByTestId('gantt');
  await expect(g).toBeVisible();
  await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)));
  for (const status of ['Done', 'On track', 'At risk', 'Unscheduled']) await expect(g.getByText(status, { exact: true }).first()).toBeVisible();
  await noAxe(page);
  await g.screenshot({ path: shot('roadmap') });
});

test('error states for 502 and 500 with retry', async ({ page }) => {
  await open(page);
  for (const status of [502, 500]) {
    await page.route('**/api/weeks**', (r) => r.fulfill({ status, contentType: 'application/json', body: '{"error":"x"}' }));
    await nav(page, 'Reports').click();
    await nav(page, 'Week').click();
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
  await nav(page, 'Week').click();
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
});

test('no unexpected console errors', () => {
  expect(consoleErrors.filter((e) => !/status of (500|502)|Failed to load resource/.test(e))).toEqual([]);
});
});
