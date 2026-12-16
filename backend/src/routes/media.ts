import path from 'node:path';
import { Router } from 'express';
import type { Db } from '../db';
import { requireAuth } from '../middleware/auth';
import { HttpError } from '../middleware/errors';
import { imageMime } from '../storage/image';
import { getStorageRoot, resolveInStorage } from '../storage/paths';
import { sendFile } from '../streaming/sendFile';

const videoTypes: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.mov': 'video/quicktime',
  '.avi': 'video/x-msvideo',
};

export const videoMime = (file: string) => videoTypes[path.extname(file).toLowerCase()] ?? 'application/octet-stream';

/** Files are only ever addressed by database id; no request carries a path. */
export function mediaRoutes(db: Db): Router {
  const router = Router();
  router.use(requireAuth(db));
  const absolute = async (relative: string) => resolveInStorage(await getStorageRoot(db), relative);

  router.get('/movies/:id', async (req, res) => {
    const movie = await db.movie.findUnique({ where: { id: req.params.id } });
    if (!movie) throw new HttpError(404, 'Film not found');
    // A player asking for an older file must reload, not receive pieces of a different one.
    if (req.query.v !== undefined && Number(req.query.v) !== movie.fileVersion) {
      throw new HttpError(409, 'This film has a new file. Reload to play it.');
    }
    const file = movie.preparedPath ?? movie.storagePath;
    await sendFile(req, res, await absolute(file), videoMime(file));
  });

  router.get('/posters/:id', async (req, res) => {
    const movie = await db.movie.findUnique({ where: { id: req.params.id } });
    if (!movie?.posterPath) throw new HttpError(404, 'No poster');
    await sendFile(req, res, await absolute(movie.posterPath), imageMime(movie.posterPath));
  });

  router.get('/subtitles/:id', async (req, res) => {
    const subtitle = await db.subtitle.findUnique({ where: { id: req.params.id } });
    if (!subtitle) throw new HttpError(404, 'Subtitle not found');
    const type = subtitle.storagePath.endsWith('.vtt') ? 'text/vtt' : 'text/x-ssa';
    await sendFile(req, res, await absolute(subtitle.storagePath), `${type}; charset=utf-8`);
  });

  router.get('/avatars/:userId', async (req, res) => {
    const user = await db.user.findUnique({ where: { id: req.params.userId } });
    if (!user?.avatar) throw new HttpError(404, 'No avatar');
    await sendFile(req, res, await absolute(user.avatar), imageMime(user.avatar));
  });

  return router;
}
