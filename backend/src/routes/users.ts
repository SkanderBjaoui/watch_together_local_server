import { randomUUID } from 'node:crypto';
import { rm, writeFile } from 'node:fs/promises';
import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db';
import { requireAdmin, requireAuth } from '../middleware/auth';
import { HttpError } from '../middleware/errors';
import { smallFile } from '../middleware/smallFile';
import { imageType } from '../storage/image';
import { ensureStorageFolders, getStorageRoot, resolveInStorage } from '../storage/paths';
import {
  createUser,
  destroyOtherSessions,
  displayNameSchema,
  hashPassword,
  passwordSchema,
  toSessionUser,
  toUserDto,
} from '../services/auth';

const createBody = z.object({
  username: z.string(),
  displayName: z.string(),
  password: z.string(),
  role: z.enum(['admin', 'member']).default('member'),
});
const updateBody = z.object({
  displayName: displayNameSchema.optional(),
  role: z.enum(['admin', 'member']).optional(),
  password: passwordSchema.optional(),
});

export function userRoutes(db: Db): Router {
  const router = Router();
  router.use(requireAuth(db));

  router.patch('/me', async (req, res) => {
    const { displayName } = z.object({ displayName: displayNameSchema }).parse(req.body);
    const user = await db.user.update({ where: { id: req.user!.id }, data: { displayName } });
    res.json(toUserDto(toSessionUser(user)));
  });

  router.put('/me/avatar', smallFile(5 * 1024 * 1024), async (req, res) => {
    const type = req.file && imageType(req.file.buffer);
    if (!req.file || !type) throw new HttpError(415, 'Choose a JPEG, PNG or WebP image');
    const root = await getStorageRoot(db);
    await ensureStorageFolders(root);
    const relative = `Posters/avatar-${randomUUID()}${type.ext}`;
    await writeFile(resolveInStorage(root, relative), req.file.buffer);
    const previous = req.user!.avatar;
    const user = await db.user.update({ where: { id: req.user!.id }, data: { avatar: relative } });
    if (previous) await rm(resolveInStorage(root, previous), { force: true });
    res.json(toUserDto(toSessionUser(user)));
  });

  router.use(requireAdmin);

  const findUser = async (id: string) => {
    const user = await db.user.findUnique({ where: { id } });
    if (!user) throw new HttpError(404, 'User not found');
    return user;
  };
  const assertNotLastAdmin = async (user: { role: string }) => {
    if (user.role === 'admin' && (await db.user.count({ where: { role: 'admin' } })) <= 1) {
      throw new HttpError(400, 'There has to be at least one admin');
    }
  };

  router.get('/', async (_req, res) => {
    const users = await db.user.findMany({ orderBy: { createdAt: 'asc' } });
    res.json(users.map((u) => toUserDto(toSessionUser(u))));
  });

  router.post('/', async (req, res) => {
    res.status(201).json(toUserDto(await createUser(db, createBody.parse(req.body))));
  });

  router.patch('/:id', async (req, res) => {
    const user = await findUser(req.params.id);
    const { displayName, role, password } = updateBody.parse(req.body);
    if (role === 'member') await assertNotLastAdmin(user);
    const updated = await db.user.update({
      where: { id: user.id },
      data: { displayName, role, passwordHash: password ? await hashPassword(password) : undefined },
    });
    if (password) await destroyOtherSessions(db, user.id, null);
    res.json(toUserDto(toSessionUser(updated)));
  });

  router.delete('/:id', async (req, res) => {
    const user = await findUser(req.params.id);
    await assertNotLastAdmin(user);
    await db.user.delete({ where: { id: user.id } });
    res.status(204).end();
  });

  return router;
}
