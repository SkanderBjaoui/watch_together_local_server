import { expect, test } from '@playwright/test';
import { signIn, uploadFilm, video } from './helpers';

test('home shows what to carry on with', async ({ page }, info) => {
  const clip = video('home.webm', [
    '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25:duration=60',
    '-c:v', 'libvpx-vp9', '-b:v', '200k', '-deadline', 'realtime',
  ]);
  await signIn(page, 'owner');
  await uploadFilm(page, clip, 'Home Film');
  await page.getByRole('link', { name: 'View film' }).click();
  await page.getByRole('link', { name: 'Play', exact: true }).click();
  await expect.poll(() => page.locator('video').evaluate((v: HTMLVideoElement) => v.readyState)).toBe(4);
  await page.keyboard.press('l');
  await page.keyboard.press('l');
  await page.keyboard.press('k');
  await expect.poll(() => page.locator('video').evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(20.3);
  await page.keyboard.press('k');
  await page.waitForTimeout(500);

  await page.getByRole('link', { name: 'Home' }).first().click();
  const carryOn = page.getByRole('region', { name: 'Continue watching' });
  await expect(carryOn.getByRole('link', { name: /Home Film/ })).toHaveAttribute('href', /\/watch\//);
  await expect(page.getByRole('region', { name: 'Recently added' })).toContainText('Home Film');
  await page.screenshot({ path: info.outputPath('home.png'), fullPage: true });

  await page.getByRole('button', { name: 'New room' }).click();
  await expect(page.getByLabel('Room name')).toBeVisible();
});

test('settings show status and keep player defaults', async ({ page }, info) => {
  await signIn(page, 'owner');
  await page.goto('/settings');
  await expect(page.getByLabel('Storage folder')).toHaveValue(/storage/);
  await expect(page.getByRole('region', { name: 'Server' })).toContainText('FFmpeg');
  await expect(page.getByRole('region', { name: 'Remote access' })).toContainText('Tailscale');

  await page.getByLabel('Subtitle size').selectOption('large');
  await page.getByLabel('Speed when watching alone').selectOption('1.25');
  await expect(page.getByText('Saved', { exact: true }).first()).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Subtitle size')).toHaveValue('large');
  await expect(page.getByLabel('Speed when watching alone')).toHaveValue('1.25');

  await page.getByLabel('Storage folder').fill('not-a-folder');
  await page.getByRole('button', { name: 'Use this folder' }).click();
  await expect(page.getByText('Give the full path of a folder')).toBeVisible();

  const convert = page.getByLabel('Allow converting films');
  await convert.uncheck();
  await expect(page.getByText('Converting switched off')).toBeVisible();
  await page.reload();
  await expect(convert).not.toBeChecked();
  await convert.check();
  await page.screenshot({ path: info.outputPath('settings.png'), fullPage: true });

  // Put the player back the way the other tests expect it.
  await page.getByLabel('Subtitle size').selectOption('medium');
  await page.getByLabel('Speed when watching alone').selectOption('1');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: info.outputPath('settings-phone.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Welcome/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('a member sees no folder and no accounts', async ({ page }) => {
  await signIn(page, 'friend');
  await page.goto('/settings');
  await expect(page.getByRole('region', { name: 'Server' })).toContainText('FFmpeg');
  await expect(page.getByLabel('Storage folder')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Accounts' })).toHaveCount(0);
});
