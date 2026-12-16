import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db';
import { requireAuth } from '../middleware/auth';
import { limiter } from '../middleware/rateLimit';
import { createSchema, type UploadService } from '../services/uploads';

export function uploadRoutes(db: Db, uploads: UploadService): Router {
  const router = Router();
  router.use(requireAuth(db));
  const createLimit = limiter({ limit: 30, windowMs: 60 * 60 * 1000, key: (req) => req.user!.id });

  router.get('/', async (req, res) => void res.json(await uploads.list(req.user!.id)));

  router.post('/', createLimit, async (req, res) => {
    res.json(await uploads.create(req.user!.id, createSchema.parse(req.body)));
  });

  router.put('/:id/chunk', async (req, res) => {
    const offset = z.coerce.number().int().nonnegative().parse(req.query.offset);
    res.json({ received: await uploads.writeChunk(req.user!.id, String(req.params.id), offset, req) });
  });

  router.post('/:id/complete', async (req, res) => {
    res.status(201).json(await uploads.complete(req.user!.id, String(req.params.id)));
  });

  router.delete('/:id', async (req, res) => {
    await uploads.cancel(req.user!.id, String(req.params.id));
    res.status(204).end();
  });

  return router;
}
