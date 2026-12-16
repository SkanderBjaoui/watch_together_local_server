import { expect, test } from '@playwright/test';
import { signIn, uploadFilm, video } from './helpers';

const sizes = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'tablet', width: 820, height: 1180 },
  { name: 'desktop', width: 1440, height: 900 },
];

test('every page fits a phone, a tablet and a desktop', async ({ page }, info) => {
  const clip = video('layout.webm', [
    '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25:duration=10',
    '-c:v', 'libvpx-vp9', '-b:v', '200k', '-deadline', 'realtime',
  ]);
  await signIn(page, 'owner');
  // A long name with no spaces is what usually pushes a layout sideways.
  await uploadFilm(page, clip, 'A_very_long_film_name_without_any_spaces_at_all_2024_1080p_WEB');
  await page.getByRole('link', { name: 'View film' }).click();
  await expect(page.getByRole('link', { name: 'Play', exact: true })).toBeVisible();
  const film = new URL(page.url()).pathname;
  const paths = ['/', '/library', film, film.replace('movies', 'watch'), '/rooms', '/uploads', '/settings'];

  const wide: string[] = [];
  for (const size of sizes) {
    await page.setViewportSize(size);
    for (const [index, path] of paths.entries()) {
      await page.goto(path);
      await expect(page.locator('h1').first()).toBeVisible();
      await page.waitForTimeout(600);
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      if (width > size.width) wide.push(`${size.name} ${path}: ${width}`);
      await page.screenshot({ path: info.outputPath(`${size.name}-${index}.png`) });
    }
  }
  expect(wide).toEqual([]);
});
