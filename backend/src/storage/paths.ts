import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config';
import type { Db } from '../db';

export const STORAGE_FOLDERS = ['Movies', 'Subtitles', 'Posters', 'Temp'] as const;

export class UnsafePath extends Error {
  constructor() {
    super('Unsafe storage path');
  }
}

export async function getStorageRoot(db: Db): Promise<string> {
  const setting = await db.setting.findUnique({ where: { key: 'storageRoot' } });
  return setting?.value ?? config.defaultStorageRoot;
}

export async function setStorageRoot(db: Db, root: string): Promise<void> {
  await db.setting.upsert({
    where: { key: 'storageRoot' },
    create: { key: 'storageRoot', value: root },
    update: { value: root },
  });
}

export async function ensureStorageFolders(root: string): Promise<void> {
  for (const folder of STORAGE_FOLDERS) await mkdir(path.join(root, folder), { recursive: true });
}

/** Turns a path stored in the database into an absolute one, refusing anything that leaves the root. */
export function resolveInStorage(root: string, relative: string): string {
  if (!relative || path.win32.isAbsolute(relative) || /^[a-zA-Z]:/.test(relative)) throw new UnsafePath();
  const base = path.resolve(root);
  const full = path.resolve(base, relative);
  const inside = path.relative(base, full);
  if (!inside || inside === '..' || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside)) throw new UnsafePath();
  return full;
}

/** Name used on disk: our own id plus a plain extension. Nothing from the uploader's filename. */
export function storedName(id: string, ext: string): string {
  const clean = ext.toLowerCase();
  return /^\.[a-z0-9]{1,5}$/.test(clean) ? `${id}${clean}` : id;
}
