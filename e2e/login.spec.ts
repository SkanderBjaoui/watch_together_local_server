import { expect, test } from '@playwright/test';

test('signing in before the page has finished starting cannot lose what was typed', async ({ page }) => {
  // As on a slow connection: the form is on screen, its script has not arrived.
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/*.js', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/login', { waitUntil: 'commit' });
  await page.getByLabel('Username').fill('owner');
  await page.getByLabel('Password').fill('password123');
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeDisabled();
  await page.getByLabel('Password').press('Enter');
  await expect(page.getByLabel('Username')).toHaveValue('owner');

  release();
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL('/');
});
