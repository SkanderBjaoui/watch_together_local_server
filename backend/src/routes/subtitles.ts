import { Router } from 'express';
import type { Db } from '../db';
import { requireAuth } from '../middleware/auth';
import { HttpError } from '../middleware/errors';
import { smallFile } from '../middleware/smallFile';
import { removeSubtitleFiles } from '../services/movies';
import { addSubtitle, subtitleFields, toSubtitleDto } from '../services/subtitles';
import { getStorageRoot } from '../storage/paths';

export function subtitleRoutes(db: Db): Router {
  const router = Router();
  const auth = requireAuth(db);

  const find = async (id: string) => {
    const subtitle = await db.subtitle.findUnique({ where: { id } });
    if (!subtitle) throw new HttpError(404, 'Subtitle not found');
    return subtitle;
  };

  router.get('/movies/:movieId/subtitles', auth, async (req, res) => {
    const subtitles = await db.subtitle.findMany({
      where: { movieId: String(req.params.movieId) },
      orderBy: { createdAt: 'asc' },
    });
    res.json(subtitles.map(toSubtitleDto));
  });

  router.post('/movies/:movieId/subtitles', auth, smallFile(5 * 1024 * 1024), async (req, res) => {
    if (!req.file) throw new HttpError(400, 'Choose a subtitle file');
    const fields = subtitleFields.parse(req.body);
    const created = await addSubtitle(db, req.user!.id, String(req.params.movieId), req.file, fields);
    res.status(201).json(toSubtitleDto(created));
  });

  router.patch('/subtitles/:id', auth, async (req, res) => {
    const subtitle = await find(String(req.params.id));
    const data = subtitleFields.partial().parse(req.body);
    res.json(toSubtitleDto(await db.subtitle.update({ where: { id: subtitle.id }, data })));
  });

  router.delete('/subtitles/:id', auth, async (req, res) => {
    const subtitle = await find(String(req.params.id));
    if (req.user!.role !== 'admin' && subtitle.uploadedById !== req.user!.id) {
      throw new HttpError(403, 'Only the person who added this subtitle, or the admin, can delete it');
    }
    await db.subtitle.delete({ where: { id: subtitle.id } });
    await removeSubtitleFiles(await getStorageRoot(db), subtitle.id);
    res.status(204).end();
  });

  return router;
}
