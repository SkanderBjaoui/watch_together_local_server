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

test('chat reaches both, stays out of the way and leaves the film alone', async () => {
  const box = (page: Page) => page.getByRole('textbox', { name: 'Chat message' });
  const chat = (page: Page) => page.getByTestId('room-chat');

  await box(friend).click();
  await friend.keyboard.type('f k hello');
  await friend.keyboard.press('Enter');
  for (const page of [owner, friend]) await expect(chat(page).getByText('f k hello')).toBeVisible();
  await expect(box(friend)).toHaveValue('');
  await expect(box(friend)).toBeFocused();
  expect(await playing()).toBe(true);
  expect(await friend.evaluate(() => Boolean(document.fullscreenElement))).toBe(false);

  await owner.waitForTimeout(6000);
  for (const page of [owner, friend]) await expect(chat(page)).toHaveAttribute('data-shown', 'false');

  await box(owner).click();
  await expect(chat(owner)).toHaveAttribute('data-shown', 'true');
  await owner.keyboard.type('مرحبا');
  await owner.waitForTimeout(500);
  expect(await chat(friend).getAttribute('data-shown')).toBe('false');
  await owner.waitForTimeout(6000);
  await expect(chat(owner)).toHaveAttribute('data-shown', 'true');
  await expect(box(owner)).toHaveValue('مرحبا');
  await owner.keyboard.press('Enter');
  await owner.keyboard.press('Escape');
  await expect(box(owner)).not.toBeFocused();
  await expect(chat(friend).getByText('مرحبا')).toBeVisible();

  // On a phone, even a very long message must not reach the controls.
  await friend.setViewportSize({ width: 390, height: 844 });
  await box(friend).click();
  await box(friend).fill('a'.repeat(500));
  await friend.keyboard.press('Enter');
  await friend.locator('video').hover({ position: { x: 20, y: 20 } });
  const bottom = await chat(friend).boundingBox().then((b) => b!.y + b!.height);
  const seek = (await friend.getByRole('slider', { name: 'Seek' }).boundingBox())!;
  expect(bottom).toBeLessThan(seek.y);
  await friend.keyboard.press('Escape');
  await friend.setViewportSize({ width: 1280, height: 720 });
});

test('a faded chat stays on screen, blurred, and notifies of a new message', async () => {
  const chat = (page: Page) => page.getByTestId('room-chat');
  const notes = (page: Page) => page.evaluate(() => (window as unknown as { notes: string[][] }).notes);
  // Stand in for the operating system, which a test browser has no way to look at.
  for (const page of [owner, friend]) {
    await page.evaluate(() => {
      const seen: string[][] = [];
      (window as unknown as { notes: string[][] }).notes = seen;
      Object.defineProperty(Notification, 'permission', { configurable: true, get: () => 'granted' });
      ServiceWorkerRegistration.prototype.showNotification = async (title, options) => void seen.push([title, options!.body!]);
    });
  }
  const send = async (text: string) => {
    const box = owner.getByRole('textbox', { name: 'Chat message' });
    await box.click();
    await box.fill(text);
    await owner.keyboard.press('Enter');
    await expect(chat(friend).getByText(text)).toBeAttached();
  };

  await owner.waitForTimeout(6000);
  await expect.soft(chat(friend)).toHaveCSS('opacity', '0.5', { timeout: 2000 });
  await expect.soft(chat(friend)).toHaveCSS('filter', 'blur(2px)', { timeout: 2000 });

  await send('psst');
  await expect(chat(friend)).toHaveAttribute('data-shown', 'true');
  await expect(chat(friend)).toHaveCSS('filter', 'none');
  await expect.poll(() => notes(friend), { timeout: 3000 }).toEqual([['Owner', 'psst']]);
  // Nothing for your own message, nor while the other can already see the chat.
  await send('still there');
  await friend.waitForTimeout(500);
  expect(await notes(friend)).toHaveLength(1);
  expect(await notes(owner)).toEqual([]);
  await owner.keyboard.press('Escape');
});

test('chat stays usable on a phone with a full list', async () => {
  const box = friend.getByRole('textbox', { name: 'Chat message' });
  const chat = friend.getByTestId('room-chat');
  const list = chat.getByRole('log');
  await friend.setViewportSize({ width: 390, height: 844 });
  await box.click();
  for (const text of ['one', 'أهلا', 'three']) {
    await box.fill(text);
    await friend.keyboard.press('Enter');
    await expect(chat.getByText(text)).toBeAttached();
  }
  // The name is isolated on its own, so the colon stays beside it whatever the message's direction.
  await expect.soft(list.locator('li bdi').last()).toHaveText('You', { useInnerText: false, timeout: 1000 });
  // iPhones zoom the page into anything smaller.
  await expect.soft(box).toHaveCSS('font-size', '16px', { timeout: 1000 });

  // Nothing may lie over the box.
  await friend.locator('video').hover({ position: { x: 20, y: 20 } });
  expect
    .soft(await box.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el;
    }))
    .toBe(true);

  // A long message can be scrolled back to its sender.
  await box.fill('b'.repeat(500));
  await friend.keyboard.press('Enter');
  await expect(chat.getByText('b'.repeat(500))).toBeAttached();
  await list.hover({ position: { x: 100, y: 10 }, force: true });
  // As far back as the start of that message.
  const back = await list.evaluate((el) => el.querySelector('li:last-child')!.getBoundingClientRect().top - el.getBoundingClientRect().top);
  await friend.mouse.wheel(0, back);
  await expect.soft(list.locator('li bdi').last()).toBeInViewport({ timeout: 1000 });
  expect.soft(await list.evaluate((el) => {
    const name = el.querySelector('li:last-child bdi')!.getBoundingClientRect();
    return name.top >= el.getBoundingClientRect().top - 1;
  })).toBe(true);

  // Pressing the messages starts writing too.
  await friend.keyboard.press('Escape');
  await box.evaluate((el: HTMLInputElement) => el.blur());
  await list.click({ position: { x: 100, y: 10 }, force: true });
  await expect.soft(box).toBeFocused({ timeout: 1000 });

  // A stray space does not pin the chat open.
  await box.focus();
  await friend.keyboard.press('Space');
  await friend.waitForTimeout(6000);
  await expect.soft(chat).toHaveAttribute('data-shown', 'false', { timeout: 1000 });
  await friend.setViewportSize({ width: 1280, height: 720 });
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

test('a half written message survives a change of film', async () => {
  const box = friend.getByRole('textbox', { name: 'Chat message' });
  await box.click();
  await box.fill('half a thought');
  const before = (await player(friend)).src;
  await owner.getByLabel('Film').selectOption({ label: 'Room Film One' });
  await expect.poll(async () => (await player(friend)).src).not.toBe(before);
  await expect.soft(box).toHaveValue('half a thought', { timeout: 3000 });
  await expect.soft(box).toBeFocused({ timeout: 1000 });
  await box.fill('');
  await box.evaluate((el: HTMLInputElement) => el.blur());
  await expect.poll(playing).toBe(true);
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

test('a message the server never gets goes back into the box', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.routeWebSocket(/socket\.io/, (ws) => {
    const server = ws.connectToServer();
    // A link that has silently died, as far as chat is concerned.
    ws.onMessage((message) => {
      if (!String(message).includes('chat:send')) server.send(message);
    });
  });
  await signIn(page, 'friend');
  await page.goto(roomUrl);
  await startWatching(page);
  const box = page.getByRole('textbox', { name: 'Chat message' });
  await box.click();
  await box.fill('are you there');
  await page.keyboard.press('Enter');
  await expect(box).toHaveValue('');
  await expect(box).toHaveValue('are you there', { timeout: 10_000 });
  await context.close();
});
