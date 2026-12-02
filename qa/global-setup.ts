import { chromium } from '@playwright/test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PASSWORD } from './playwright.config';

export const STATE = join(tmpdir(), 'devutil-qa-state.json');

/** The login limiter allows 5 attempts a minute, so sign in once and share the session. */
export default async function globalSetup(): Promise<void> {
  const browser = await chromium.launch();
  const page = await browser.newPage({ baseURL: 'http://127.0.0.1:3100' });
  await page.goto('/');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'Development utilization', exact: true }).waitFor();
  await page.context().storageState({ path: STATE });
  await browser.close();
}
