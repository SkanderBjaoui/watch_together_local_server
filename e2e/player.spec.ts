import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { media, signIn, uploadFilm, video } from './helpers';

let clip: string;
let vtt: string;
let ass: string;
test.beforeAll(() => {
  // WebM, because the test browser has no H.264 decoder.
  clip = video('player.webm', [
    '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25:duration=60',
    '-f', 'lavfi', '-i', 'sine=frequency=300:duration=60',
    '-c:v', 'libvpx-vp9', '-b:v', '300k', '-deadline', 'realtime', '-c:a', 'libopus', '-shortest',
  ]);
  vtt = path.join(media, 'arabic.srt');
  writeFileSync(vtt, '1\n00:00:00,000 --> 00:00:59,000\nمرحبا بكم في السينما\n');
  ass = path.join(media, 'styled.ass');
  writeFileSync(
    ass,
    `[Script Info]
ScriptType: v4.00+
PlayResX: 640
PlayResY: 360

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, Italic, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,44,&H0000FFFF,&H00000000,&H00000000,1,0,1,3,0,8,10,10,20,1

[Events]
Format: Layer, Start, End, Style, Text
Dialogue: 0,0:00:00.00,0:00:59.00,Default,ASS مرحبا Français
`,
  );
});

const state = (page: Page) =>
  page.locator('video').evaluate((v: HTMLVideoElement) => ({
    paused: v.paused,
    time: v.currentTime,
    volume: v.volume,
    cues: Array.from(v.textTracks).flatMap((t) => (t.mode === 'showing' ? Array.from(t.cues ?? []).map((c) => (c as VTTCue).text) : [])),
  }));

async function addSubtitle(page: Page, file: string, name: string) {
  await page.getByRole('button', { name: 'Add subtitle' }).first().click();
  await page.locator('dialog[open] input[type=file]').setInputFiles(file);
  await page.getByLabel('Name shown in the player').fill(name);
  await page.locator('dialog[open]').getByRole('button', { name: 'Add subtitle' }).click();
  await expect(page.getByRole('button', { name: `Rename ${name}` })).toBeVisible();
}

test('plays, seeks, shows both kinds of subtitle and remembers settings', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await signIn(page, 'owner');
  await uploadFilm(page, clip, 'Player Film');
  await page.getByRole('link', { name: 'View film' }).click();
  await addSubtitle(page, vtt, 'العربية');
  await addSubtitle(page, ass, 'Styled');
  await page.getByRole('link', { name: 'Play', exact: true }).click();

  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await page.keyboard.press('k');
  await expect.poll(async () => (await state(page)).time).toBeGreaterThan(0.5);
  await page.keyboard.press('k');
  expect((await state(page)).paused).toBe(true);
  const before = (await state(page)).time;
  await page.keyboard.press('l');
  await expect.poll(async () => (await state(page)).time).toBeCloseTo(before + 10, 0);
  await page.keyboard.press('ArrowDown');
  await expect.poll(async () => (await state(page)).volume).toBeCloseTo(0.9, 2);

  await page.getByRole('button', { name: 'Subtitles' }).click();
  await page.getByRole('menuitemradio', { name: 'العربية' }).click();
  await page.getByRole('button', { name: 'large' }).click();
  await expect.poll(async () => (await state(page)).cues).toEqual(['مرحبا بكم في السينما']);
  await page.getByRole('button', { name: 'Subtitles' }).click();
  await page.screenshot({ path: info.outputPath('vtt.png') });

  await page.waitForTimeout(800);
  await page.reload();
  await expect.poll(async () => (await state(page)).cues).toEqual(['مرحبا بكم في السينما']);
  await expect.poll(async () => (await state(page)).volume).toBeCloseTo(0.9, 2);
  await expect.poll(async () => (await state(page)).time).toBeGreaterThan(9);

  await page.getByRole('button', { name: 'Subtitles' }).click();
  await page.getByRole('menuitemradio', { name: 'Styled' }).click();
  await page.getByRole('button', { name: 'Subtitles' }).click();
  await expect(page.locator('video ~ div canvas, video ~ canvas')).toHaveCount(1);
  await page.waitForTimeout(4000);
  await page.screenshot({ path: info.outputPath('ass.png') });
  expect(errors).toEqual([]);

  await page.getByRole('button', { name: 'Subtitles' }).click();
  await page.getByRole('menuitemradio', { name: 'Off' }).click();
  await expect.poll(async () => (await state(page)).cues).toEqual([]);
  await expect(page.locator('video ~ div canvas, video ~ canvas')).toHaveCount(0);
});

test('a styled subtitle picked while paused shows at once, with Arabic letters', async ({ page }) => {
  // A plain grey film: any change on screen has to come from the subtitle.
  const plain = video('plain.webm', ['-f', 'lavfi', '-i', 'color=c=gray:size=640x360:rate=25:duration=20', '-c:v', 'libvpx-vp9', '-deadline', 'realtime']);
  const missingGlyphs: string[] = [];
  page.on('console', (m) => m.text().includes('failed to find any fallback') && missingGlyphs.push(m.text()));
  await signIn(page, 'owner');
  await uploadFilm(page, plain, 'Plain Film');
  await page.getByRole('link', { name: 'View film' }).click();
  await addSubtitle(page, ass, 'Styled');
  await page.getByRole('link', { name: 'Play', exact: true }).click();
  await expect.poll(async () => page.locator('video').evaluate((v: HTMLVideoElement) => v.readyState)).toBe(4);
  const box = (await page.locator('video').boundingBox())!;
  const top = () => page.screenshot({ clip: { x: box.x + box.width * 0.25, y: box.y + 20, width: box.width * 0.5, height: 90 } });
  await page.waitForTimeout(1500);
  const without = await top();
  expect((await top()).equals(without)).toBe(true);

  await page.getByRole('button', { name: 'Subtitles' }).click();
  await page.getByRole('menuitemradio', { name: 'Styled' }).click();
  await page.getByRole('button', { name: 'Subtitles' }).click();

  await expect.poll(async () => (await top()).equals(without), { timeout: 10_000 }).toBe(false);
  expect((await state(page)).paused).toBe(true);
  await page.screenshot({ path: test.info().outputPath('ass-paused.png') });
  expect(missingGlyphs).toEqual([]);
});
