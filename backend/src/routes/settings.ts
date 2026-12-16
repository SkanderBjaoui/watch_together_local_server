import { randomUUID } from 'node:crypto';
import { rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import type { StatusDto } from '@wt/shared';
import type { Db } from '../db';
import { requireAdmin, requireAuth } from '../middleware/auth';
import { HttpError } from '../middleware/errors';
import { ffmpegVersion, storageUsage, tailscaleStatus } from '../services/status';
import { ensureStorageFolders, getStorageRoot, resolveInStorage, setStorageRoot } from '../storage/paths';
import { version } from '../../package.json';

const body = z.object({
  storageFolder: z.string().trim().min(1).max(500).optional(),
  conversionEnabled: z.boolean().optional(),
});

/** How many of the files the library knows about are not under `root`. */
async function missingFiles(db: Db, root: string): Promise<number> {
  const movies = await db.movie.findMany({ select: { storagePath: true, preparedPath: true, posterPath: true } });
  const subtitles = await db.subtitle.findMany({ select: { storagePath: true } });
  const users = await db.user.findMany({ select: { avatar: true } });
  const listed = [
    ...movies.flatMap((m) => [m.storagePath, m.preparedPath, m.posterPath]),
    ...subtitles.map((s) => s.storagePath),
    ...users.map((u) => u.avatar),
  ].filter((file): file is string => Boolean(file));
  const found = await Promise.all(
    listed.map((file) =>
      stat(resolveInStorage(root, file)).then(
        (s) => s.isFile(),
        () => false,
      ),
    ),
  );
  return found.filter((ok) => !ok).length;
}

async function useFolder(db: Db, folder: string): Promise<void> {
  const root = path.resolve(folder);
  const isFolder = path.isAbsolute(folder) && (await stat(root).then((s) => s.isDirectory(), () => false));
  if (!isFolder) throw new HttpError(400, 'Give the full path of a folder that already exists, such as D:\\Films');
  if (await db.movie.findFirst({ where: { playback: 'preparing' } })) {
    throw new HttpError(409, 'Wait until films have finished preparing');
  }
  const missing = await missingFiles(db, root);
  if (missing) {
    const files = missing === 1 ? '1 file is' : `${missing} files are`;
    throw new HttpError(400, `${files} missing from that folder. Move the whole storage folder there first.`);
  }
  try {
    await ensureStorageFolders(root);
    const probe = path.join(root, 'Temp', `.write-test-${randomUUID()}`);
    await writeFile(probe, '');
    await rm(probe);
  } catch {
    throw new HttpError(400, 'WatchTogether cannot write to that folder');
  }
  await setStorageRoot(db, root);
}

export function settingsRoutes(db: Db): Router {
  const router = Router();
  router.use(requireAuth(db));

  const read = async (admin: boolean): Promise<StatusDto> => {
    const root = await getStorageRoot(db);
    const setting = await db.setting.findUnique({ where: { key: 'conversionEnabled' } });
    const [usage, ffmpeg, tailscale] = await Promise.all([storageUsage(root), ffmpegVersion(), tailscaleStatus()]);
    return {
      storage: { ...(admin ? { folder: root } : {}), ...usage },
      server: { uptime: process.uptime(), version, ffmpeg },
      tailscale,
      conversionEnabled: setting?.value !== 'false',
    };
  };

  router.get('/status', async (req, res) => void res.json(await read(req.user!.role === 'admin')));

  router.put('/', requireAdmin, async (req, res) => {
    const { storageFolder, conversionEnabled } = body.parse(req.body);
    if (storageFolder !== undefined) await useFolder(db, storageFolder);
    if (conversionEnabled !== undefined) {
      const value = String(conversionEnabled);
      await db.setting.upsert({ where: { key: 'conversionEnabled' }, create: { key: 'conversionEnabled', value }, update: { value } });
    }
    res.json(await read(true));
  });

  return router;
}
