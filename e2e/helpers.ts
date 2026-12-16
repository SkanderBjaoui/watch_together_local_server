import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { expect, type Page } from '@playwright/test';

export const media = path.join(import.meta.dirname, '.media');

/** Generates a test video once per run. */
export function video(name: string, args: string[]): string {
  mkdirSync(media, { recursive: true });
  const file = path.join(media, name);
  execFileSync('ffmpeg', ['-y', '-v', 'error', ...args, file]);
  return file;
}

export async function signIn(page: Page, username: 'owner' | 'friend') {
  await page.goto('/login');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL('/');
}

/** Uploads through the upload page and waits for it to land in the library. */
export async function uploadFilm(page: Page, file: string, name: string) {
  await page.goto('/uploads');
  await page.locator('input[type=file][multiple]').setInputFiles(file);
  await page.getByLabel('Name').fill(name);
  await page.getByRole('button', { name: 'Start upload' }).click();
  await expect(page.getByRole('link', { name: 'View film' })).toBeVisible({ timeout: 60_000 });
}
