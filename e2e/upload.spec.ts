import { statSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { signIn, uploadFilm, video } from './helpers';

let big: string;
test.beforeAll(() => {
  // Constant bitrate so the file is reliably several 10 MB chunks long.
  big = video('big.mp4', [
    '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=25:duration=20',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '14M', '-minrate', '14M', '-maxrate', '14M',
    '-bufsize', '14M', '-x264-params', 'nal-hrd=cbr', '-pix_fmt', 'yuv420p',
  ]);
});

test('an upload interrupted by a reload resumes where it stopped', async ({ page }) => {
  expect(statSync(big).size).toBeGreaterThan(25 * 1024 * 1024);
  const offsets: number[] = [];
  let slow = true;
  await page.route('**/api/uploads/*/chunk*', async (route) => {
    offsets.push(Number(new URL(route.request().url()).searchParams.get('offset')));
    if (slow) await new Promise((r) => setTimeout(r, 2000));
    await route.continue().catch(() => {});
  });

  await signIn(page, 'friend');
  await page.goto('/uploads');
  await page.locator('input[type=file][multiple]').setInputFiles(big);
  await page.getByLabel('Name').fill('Big Film');
  await page.getByRole('button', { name: 'Start upload' }).click();
  await expect.poll(() => offsets.length).toBeGreaterThan(1);

  page.on('dialog', (dialog) => void dialog.accept());
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Unfinished' })).toBeVisible();

  slow = false;
  offsets.length = 0;
  await uploadFilm(page, big, 'Big Film');
  expect(offsets[0]).toBeGreaterThan(0);

  await page.goto('/library');
  await expect(page.getByText('Big Film')).toBeVisible();
});

test('the library searches and the film page shows the original filename', async ({ page }) => {
  await signIn(page, 'owner');
  await page.goto('/library');
  await page.getByLabel('Search by name').fill('nothing like this');
  await expect(page.getByText('Nothing matches')).toBeVisible();
  await page.getByLabel('Search by name').fill('big');
  await page.getByRole('link', { name: /Big Film/ }).click();
  await expect(page.getByRole('heading', { name: 'Big Film' })).toBeVisible();
  await expect(page.getByText('big.mp4')).toBeVisible();
});
