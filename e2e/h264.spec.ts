import { expect, test, type Page } from '@playwright/test';
import { signIn, uploadFilm, video } from './helpers';

// The bundled test browser cannot decode H.264, which most films use. Edge is part of Windows and can.
test.use({ channel: 'msedge' });

const player = (page: Page) =>
  page.locator('video').evaluate((v: HTMLVideoElement) => ({ paused: v.paused, time: v.currentTime, width: v.videoWidth, failed: v.error?.code }));

test('a typical MKV download is repackaged and plays in step for two people', async ({ browser }) => {
  const clip = video('typical.mkv', [
    '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=24:duration=60',
    '-f', 'lavfi', '-i', 'sine=frequency=300:duration=60',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'ac3', '-shortest',
  ]);
  const contexts = [await browser.newContext(), await browser.newContext()];
  const [owner, friend] = [await contexts[0].newPage(), await contexts[1].newPage()];
  await signIn(owner, 'owner');
  await signIn(friend, 'friend');
  await uploadFilm(owner, clip, 'Typical Film');
  await owner.getByRole('link', { name: 'View film' }).click();
  await owner.getByRole('link', { name: 'Watch together' }).click({ timeout: 60_000 });
  await owner.getByLabel('Room name').fill('H264');
  await owner.getByRole('button', { name: 'Create room' }).click();
  await expect(owner).toHaveURL(/\/rooms\/[\w-]{10,}$/);
  await friend.goto(owner.url());
  await owner.getByRole('button', { name: 'Start watching' }).click();
  await friend.getByRole('button', { name: 'Start watching' }).click();

  await friend.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(async () => (await player(owner)).time).toBeGreaterThan(5);
  const [a, b] = await Promise.all([player(owner), player(friend)]);
  expect(a).toMatchObject({ paused: false, width: 1280, failed: undefined });
  expect(b).toMatchObject({ paused: false, width: 1280, failed: undefined });
  expect(Math.abs(a.time - b.time)).toBeLessThan(0.3);
  for (const context of contexts) await context.close();
});
