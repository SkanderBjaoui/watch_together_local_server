import { randomUUID } from 'node:crypto';
import { rm, writeFile } from 'node:fs/promises';
import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db';
import { requireAuth } from '../middleware/auth';
import { HttpError } from '../middleware/errors';
import { smallFile } from '../middleware/smallFile';
import { deleteMovie, metadataSchema, toMovieDto } from '../services/movies';
import { imageType } from '../storage/image';
import { ensureStorageFolders, getStorageRoot, resolveInStorage } from '../storage/paths';

const listQuery = z.object({
  q: z.string().trim().max(200).optional(),
  genre: z.string().max(60).optional(),
  year: z.coerce.number().int().optional(),
  sort: z.enum(['added', 'title', 'year']).default('added'),
});

export function movieRoutes(db: Db): Router {
  const router = Router();
  router.use(requireAuth(db));

  const find = async (id: string) => {
    const movie = await db.movie.findUnique({ where: { id } });
    if (!movie) throw new HttpError(404, 'Film not found');
    return movie;
  };

  router.get('/', async (req, res) => {
    const { q, genre, year, sort } = listQuery.parse(req.query);
    const movies = await db.movie.findMany({
      where: { displayName: q ? { contains: q } : undefined, genre: genre || undefined, releaseYear: year },
      orderBy:
        sort === 'title'
          ? { displayName: 'asc' }
          : sort === 'year'
            ? [{ releaseYear: 'desc' }, { displayName: 'asc' }]
            : { createdAt: 'desc' },
    });
    res.json(movies.map(toMovieDto));
  });

  router.get('/:id', async (req, res) => void res.json(toMovieDto(await find(String(req.params.id)))));

  router.patch('/:id', async (req, res) => {
    const movie = await find(String(req.params.id));
    const data = metadataSchema.partial().parse(req.body);
    res.json(toMovieDto(await db.movie.update({ where: { id: movie.id }, data })));
  });

  router.put('/:id/poster', smallFile(10 * 1024 * 1024), async (req, res) => {
    const movie = await find(String(req.params.id));
    const type = req.file && imageType(req.file.buffer);
    if (!req.file || !type) throw new HttpError(415, 'Choose a JPEG, PNG or WebP image');
    const root = await getStorageRoot(db);
    await ensureStorageFolders(root);
    const relative = `Posters/${movie.id}-${randomUUID().slice(0, 8)}${type.ext}`;
    await writeFile(resolveInStorage(root, relative), req.file.buffer);
    const updated = await db.movie.update({ where: { id: movie.id }, data: { posterPath: relative } });
    if (movie.posterPath) await rm(resolveInStorage(root, movie.posterPath), { force: true });
    res.json(toMovieDto(updated));
  });

  router.delete('/:id', async (req, res) => {
    const movie = await find(String(req.params.id));
    if (req.user!.role !== 'admin' && movie.uploadedById !== req.user!.id) {
      throw new HttpError(403, 'Only the person who uploaded this film, or the admin, can delete it');
    }
    await deleteMovie(db, movie);
    res.status(204).end();
  });

  return router;
}
