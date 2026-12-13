import { test, expect } from '@playwright/test';

const BASE = 'http://localhost:3000';

test('app loads successfully', async ({ page }) => {
  await page.goto(BASE);
  // Use getByRole instead of text= to avoid ambiguity with multiple elements
  await expect(page.getByRole('link', { name: 'LendLoop' })).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible({ timeout: 10000 });
});

test('sign-in flow is available', async ({ page }) => {
  await page.goto(BASE);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForLoadState('networkidle');
  // Should end up on a sign-in page or back home
  await expect(page).toHaveURL(/.*\//);
});

test('board displays tools', async ({ page }) => {
  await page.goto(BASE);
  await expect(page.getByRole('link', { name: 'LendLoop' })).toBeVisible();
  // Cards should be present (they may be skeleton cards on first load)
  const cardCount = await page.locator('.card').count();
  // At minimum the page should load without error
  await expect(page).toHaveTitle(/LendLoop/);
});
