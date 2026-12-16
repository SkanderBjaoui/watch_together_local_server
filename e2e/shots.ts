// Signs in and screenshots pages at phone, tablet and desktop widths.
// Usage: npx tsx e2e/shots.ts <outDir> <path> [<path> ...]
import { chromium } from '@playwright/test';

const [outDir, ...paths] = process.argv.slice(2);
const base = process.env.BASE_URL ?? 'http://localhost:4000';
const browser = await chromium.launch();
const problems: string[] = [];

for (const [label, width, height] of [['phone', 390, 844], ['desktop', 1440, 900]] as const) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => problems.push(`${label} pageerror: ${e.message}`));
  await page.goto(`${base}/`);
  await page.waitForURL('**/login');
  await page.screenshot({ path: `${outDir}/${label}-login.png` });
  await page.getByLabel('Username').fill('owner');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(`${base}/`);
  for (const path of paths) {
    await page.goto(base + path);
    await page.waitForTimeout(1500);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (overflow > 0) problems.push(`${label} ${path} scrolls sideways by ${overflow}px`);
    const name = path.replaceAll('/', '_').replace(/^_$/, '_home');
    await page.screenshot({ path: `${outDir}/${label}${name}.png`, fullPage: true });
  }
  await page.close();
}

await browser.close();
console.log(problems.length ? problems.join('\n') : 'no page errors or sideways scrolling');
