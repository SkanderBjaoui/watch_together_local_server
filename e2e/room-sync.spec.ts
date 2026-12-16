import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { media, signIn, uploadFilm, video } from './helpers';

// One story told in order: a later step depends on the room the earlier ones left.
test.describe.configure({ mode: 'serial' });

let owner: Page;
let friend: Page;
let contexts: BrowserContext[];
let roomUrl: string;

const film = (name: string, pattern: string) =>
  video(name, [
    '-f', 'lavfi', '-i', `${pattern}=size=640x360:rate=25:duration=180`,
    '-f', 'lavfi', '-i', 'sine=frequency=300:duration=180',
    '-c:v', 'libvpx-vp9', '-b:v', '300k', '-deadline', 'realtime', '-c:a', 'libopus', '-shortest',
  ]);

const player = (page: Page) =>
  page.locator('video').evaluate((v: HTMLVideoElement) => ({
    paused: v.paused,
    time: v.currentTime,
    volume: v.volume,
    src: v.getAttribute('src'),
    showing: Array.from(v.textTracks).filter((t) => t.mode === 'showing').length,
  }));
const both = () => Promise.all([player(owner), player(friend)]);
const playing = async () => (await both()).every((p) => !p.paused);
const paused = async () => (await both()).every((p) => p.paused);
const apart = async () => {
  const [a, b] = await both();
  return Math.abs(a.time - b.time);
};
// Controls hide while a film plays; like a person, move the pointer first.
const press = async (page: Page, name: string) => {
  await page.locator('video').hover({ position: { x: 20, y: 20 } });
  await page.locator('video').hover({ position: { x: 40, y: 40 } });
  await page.getByRole('button', { name, exact: true }).click();
};

async function startWatching(page: Page) {
  await page.getByRole('button', { name: 'Start watching' }).click();
}

test.beforeAll(async ({ browser }) => {
  const first = film('room-one.webm', 'testsrc2');
  const second = film('room-two.webm', 'testsrc');
  const srt = path.join(media, 'room.srt');
  writeFileSync(srt, '1\n00:00:00,000 --> 00:00:59,000\nOnly for me\n');

  contexts = [await browser.newContext(), await browser.newContext()];
  [owner, friend] = [await contexts[0].newPage(), await contexts[1].newPage()];
  await signIn(owner, 'owner');
  await signIn(friend, 'friend');

  await uploadFilm(owner, second, 'Room Film Two');
  await uploadFilm(owner, first, 'Room Film One');
  await owner.getByRole('link', { name: 'View film' }).click();
  await owner.getByRole('button', { name: 'Add subtitle' }).first().click();
  await owner.locator('dialog[open] input[type=file]').setInputFiles(srt);
  await owner.getByLabel('Name shown in the player').fill('English');
  await owner.locator('dialog[open]').getByRole('button', { name: 'Add subtitle' }).click();
  await expect(owner.getByRole('button', { name: 'Rename English' })).toBeVisible();

  await owner.getByRole('link', { name: 'Watch together' }).click();
  await owner.getByLabel('Room name').fill('Friday night');
  await owner.getByRole('button', { name: 'Create room' }).click();
  await expect(owner).toHaveURL(/\/rooms\/[\w-]{10,}$/);
  roomUrl = owner.url();

  await friend.goto(roomUrl);
  await startWatching(owner);
  await startWatching(friend);
});

test.afterAll(async () => {
  for (const context of contexts) await context.close();
});

test('the guest can start the film for both', async () => {
  await expect(owner.getByText('Friend', { exact: true }).first()).toBeVisible();
  await press(friend, 'Play');
  await expect.poll(playing).toBe(true);
});

test('either of them pauses both on the same position', async () => {
  for (const [presser, starter] of [[owner, friend], [friend, owner]]) {
    await owner.waitForTimeout(1500);
    await press(presser, 'Pause');
    await expect.poll(paused).toBe(true);
    await expect.poll(apart).toBeLessThan(0.2);
    await press(starter, 'Play');
    await expect.poll(playing).toBe(true);
  }
});

test('they stay together while playing', async () => {
  await owner.waitForTimeout(10_000);
  expect(await playing()).toBe(true);
  expect(await apart()).toBeLessThan(0.3);
});

test('only the host can seek, and it moves both', async () => {
  await expect(friend.getByRole('slider', { name: 'Seek' })).toBeDisabled();
  await owner.locator('body').press('l');
  await owner.locator('body').press('l');
  await expect.poll(async () => (await both()).every((p) => p.time > 30 && !p.paused)).toBe(true);
  await expect.poll(apart).toBeLessThan(0.3);
});

test('a pause the browser makes on one side makes the room wait, then both carry on', async () => {
  await owner.locator('video').evaluate((v) => {
    v.addEventListener('pause', () => ((window as unknown as { pauses: number }).pauses = 1), { once: true });
  });
  await friend.locator('video').evaluate((v: HTMLVideoElement) => v.pause());
  await expect.poll(() => owner.evaluate(() => (window as unknown as { pauses?: number }).pauses)).toBe(1);
  await expect.poll(playing).toBe(true);
});

test('subtitles and volume are personal', async () => {
  const [ownerBefore, friendBefore] = await both();
  await press(friend, 'Subtitles');
  await friend.getByRole('menuitemradio', { name: 'English' }).click();
  await press(friend, 'Subtitles');
  await friend.locator('body').press('ArrowDown');
  await expect.poll(async () => (await player(friend)).showing).toBe(1);
  expect((await player(friend)).volume).toBeCloseTo(friendBefore.volume - 0.1, 2);
  expect((await player(owner)).showing).toBe(0);
  expect((await player(owner)).volume).toBe(ownerBefore.volume);
  expect(await playing()).toBe(true);
});

test('the room fits a desktop and a phone screen', async ({}, info) => {
  // On a small laptop the whole player, controls included, is on screen without scrolling.
  await owner.evaluate(() => scrollTo(0, 0));
  await owner.locator('video').hover({ position: { x: 30, y: 30 } });
  await expect(owner.getByRole('button', { name: 'Full screen' })).toBeInViewport({ ratio: 1 });
  await owner.screenshot({ path: info.outputPath('room-desktop.png') });

  await friend.setViewportSize({ width: 390, height: 844 });
  await friend.locator('video').hover({ position: { x: 30, y: 30 } });
  await friend.screenshot({ path: info.outputPath('room-phone.png') });
  const time = (await friend.getByText(/^\d+:\d\d \/ \d+:\d\d$/).boundingBox())!;
  expect(time.height).toBeLessThan(28);
  await press(friend, 'Subtitles');
  await friend.screenshot({ path: info.outputPath('room-phone-menu.png') });
  // Nothing of the track list may be cut off.
  await expect(friend.getByRole('menuitemradio', { name: 'Off' })).toBeInViewport({ ratio: 1 });
  await expect(friend.getByRole('menuitemradio', { name: 'English' })).toBeInViewport({ ratio: 1 });
  await press(friend, 'Subtitles');
  expect(await friend.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await friend.setViewportSize({ width: 1280, height: 720 });
});

test('while one cannot load, both wait; when it loads, both carry on', async () => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await friend.route('**/media/movies/**', async (route) => {
    await held;
    await route.continue();
  });
  const before = (await player(owner)).src;
  await owner.getByLabel('Film').selectOption({ label: 'Room Film Two' });
  await expect.poll(async () => (await player(owner)).src).not.toBe(before);
  await expect(owner.getByText('Waiting for Friend')).toBeVisible();
  await owner.waitForTimeout(3000);
  expect((await player(owner)).paused).toBe(true);

  release();
  await expect.poll(playing).toBe(true);
  await expect.poll(apart).toBeLessThan(0.3);
  await friend.unroute('**/media/movies/**');
});

test('dragging to the very end does not leave the room waiting, and play starts over', async () => {
  await owner.locator('video').hover({ position: { x: 60, y: 60 } });
  await owner.getByRole('slider', { name: 'Seek' }).press('End');
  await expect.poll(async () => (await both()).every((p) => p.paused && p.time > 179)).toBe(true);
  await expect(owner.getByText(/^(Waiting for|Loading)/)).toHaveCount(0);
  await press(friend, 'Play');
  await expect.poll(async () => (await both()).every((p) => !p.paused && p.time < 30)).toBe(true);
});

test('native full-screen controls, as on an iPhone, act on the room', async () => {
  const native = (page: Page, value: boolean) =>
    page.locator('video').evaluate((v, on) => Object.defineProperty(v, 'webkitDisplayingFullscreen', { value: on, configurable: true }), value);
  await native(owner, true);
  await native(friend, true);

  await friend.locator('video').evaluate((v: HTMLVideoElement) => v.pause());
  await expect.poll(paused).toBe(true);
  await owner.waitForTimeout(2500);
  expect(await paused()).toBe(true);

  await friend.locator('video').evaluate((v: HTMLVideoElement) => v.play());
  await expect.poll(playing).toBe(true);

  // The host's scrubbing moves both; the guest's is put back.
  await owner.locator('video').evaluate((v: HTMLVideoElement) => (v.currentTime = 90));
  await expect.poll(async () => (await both()).every((p) => p.time > 89 && !p.paused)).toBe(true);
  await friend.locator('video').evaluate((v: HTMLVideoElement) => (v.currentTime = 10));
  await expect.poll(async () => (await both()).every((p) => p.time > 89 && !p.paused)).toBe(true);
  await expect.poll(apart).toBeLessThan(0.3);

  await native(owner, false);
  await native(friend, false);
});

test('a viewer who leaves does not stop the other', async () => {
  await friend.close();
  await expect(owner.getByText('Away')).toBeVisible();
  const at = (await player(owner)).time;
  await owner.waitForTimeout(2000);
  expect((await player(owner)).paused).toBe(false);
  expect((await player(owner)).time).toBeGreaterThan(at + 1);
});

test('a password room asks the other person for it', async () => {
  const page = await contexts[1].newPage();
  await owner.goto('/rooms');
  await owner.getByRole('button', { name: 'New room' }).click();
  await owner.getByLabel('Room name').fill('Secret');
  await owner.getByLabel('Password (optional)').fill('popcorn');
  await owner.getByRole('button', { name: 'Create room' }).click();
  await expect(owner).toHaveURL(/\/rooms\/[\w-]{10,}$/);

  await page.goto(owner.url());
  await page.getByLabel('Room password').fill('wrong');
  await page.getByRole('button', { name: 'Join' }).click();
  await expect(page.getByText('Wrong room password')).toBeVisible();
  await page.getByLabel('Room password').fill('popcorn');
  await page.getByRole('button', { name: 'Join' }).click();
  await expect(page.getByRole('heading', { name: 'Secret' })).toBeVisible();
});

test('a device that drops out and returns does not take over from a newer one', async ({ browser }) => {
  const asleep = await browser.newContext();
  const laptop = await asleep.newPage();
  let offline = false;
  const open: { close(): void }[] = [];
  await laptop.route('**/socket.io/**', (route) => (offline ? route.abort() : route.continue()));
  await laptop.routeWebSocket(/socket\.io/, (ws) => {
    if (offline) return void ws.close();
    const server = ws.connectToServer();
    open.push({ close: () => void (ws.close(), server.close()) });
  });
  await signIn(laptop, 'owner');
  await laptop.goto(roomUrl);
  await startWatching(laptop);

  offline = true;
  for (const connection of open.splice(0)) connection.close();
  await expect(laptop.getByText('Reconnecting')).toBeVisible();

  const newer = await browser.newContext();
  const phone = await newer.newPage();
  await signIn(phone, 'owner');
  await phone.goto(roomUrl);
  await startWatching(phone);

  offline = false;
  await expect(laptop.getByText('You opened this room somewhere else')).toBeVisible();
  await expect(phone.getByRole('button', { name: 'Play', exact: true }).or(phone.getByRole('button', { name: 'Pause' }))).toBeVisible();
  await expect(phone.getByText('You opened this room somewhere else')).toHaveCount(0);
  await asleep.close();
  await newer.close();
});

test('both players move to the new file when a copy finishes', async () => {
  await owner.goto(roomUrl);
  await startWatching(owner);
  const address = () => owner.locator('video').getAttribute('src');
  await expect.poll(address).toContain('?v=0');
  const id = (await address())!.split('/').pop()!.split('?')[0];
  await owner.evaluate(
    (movie) => fetch(`/api/movies/${movie}/convert`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"preset":"small"}' }),
    id,
  );
  // This test browser cannot decode the new MP4; what matters is that it asks for it.
  await expect.poll(address, { timeout: 60_000 }).toContain('?v=1');
});
