import { randomBytes } from 'node:crypto';
import type { Prisma } from '../generated/prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import type { RoomDto } from '@wt/shared';
import type { Db } from '../db';
import { requireAuth } from '../middleware/auth';
import { HttpError } from '../middleware/errors';
import { limiter } from '../middleware/rateLimit';
import { hashPassword, verifyPassword } from '../services/auth';
import { toMovieDto } from '../services/movies';
import { isPlayable, type RoomHub } from '../services/rooms';

const createSchema = z.object({
  name: z.string().trim().min(1).max(60),
  movieId: z.string().max(100).nullish(),
  password: z.string().max(200).optional(),
});

export const roomInclude = (userId: string) =>
  ({ movie: true, host: true, members: { where: { userId } } }) satisfies Prisma.RoomInclude;

export function toRoomDto(room: Prisma.RoomGetPayload<{ include: ReturnType<typeof roomInclude> }>, hub: RoomHub): RoomDto {
  return {
    id: room.id,
    name: room.name,
    inviteCode: room.inviteCode,
    needsPassword: Boolean(room.passwordHash),
    hostId: room.hostId,
    hostName: room.host.displayName,
    movie: room.movie ? toMovieDto(room.movie) : null,
    isMember: room.members.length > 0,
    viewers: hub.viewers(room.id),
  };
}

export function roomRoutes(db: Db, hub: RoomHub): Router {
  const router = Router();
  router.use(requireAuth(db));

  const byCode = async (code: string, userId: string) => {
    const room = await db.room.findUnique({ where: { inviteCode: code }, include: roomInclude(userId) });
    if (!room) throw new HttpError(404, 'This room does not exist, or it was closed');
    return room;
  };

  router.get('/', async (req, res) => {
    const found = await db.room.findMany({ include: roomInclude(req.user!.id), orderBy: { lastUpdatedAt: 'desc' } });
    res.json(found.map((room) => toRoomDto(room, hub)));
  });

  router.post('/', async (req, res) => {
    const { name, movieId, password } = createSchema.parse(req.body);
    if (movieId) {
      const movie = await db.movie.findUnique({ where: { id: movieId } });
      if (!movie || !isPlayable(movie)) throw new HttpError(400, 'Choose a film that is ready to play');
    }
    const room = await db.room.create({
      data: {
        name,
        movieId: movieId ?? null,
        passwordHash: password ? await hashPassword(password) : null,
        inviteCode: randomBytes(16).toString('base64url'),
        hostId: req.user!.id,
        members: { create: { userId: req.user!.id } },
      },
      include: roomInclude(req.user!.id),
    });
    res.status(201).json(toRoomDto(room, hub));
  });

  router.get('/:code', async (req, res) => void res.json(toRoomDto(await byCode(String(req.params.code), req.user!.id), hub)));

  router.post(
    '/:code/join',
    limiter({
      limit: 10,
      windowMs: 15 * 60 * 1000,
      onlyFailures: true,
      key: (req) => `${req.params.code}|${req.user!.id}`,
    }),
    async (req, res) => {
      const userId = req.user!.id;
      const room = await byCode(String(req.params.code), userId);
      if (room.members.length === 0) {
        const { password } = z.object({ password: z.string().max(200).optional() }).parse(req.body ?? {});
        if (room.passwordHash && !(password && (await verifyPassword(room.passwordHash, password)))) {
          throw new HttpError(403, 'Wrong room password');
        }
        await db.roomMember.upsert({
          where: { roomId_userId: { roomId: room.id, userId } },
          create: { roomId: room.id, userId },
          update: {},
        });
      }
      res.json(toRoomDto(await byCode(room.inviteCode, userId), hub));
    },
  );

  router.delete('/:id', async (req, res) => {
    const room = await db.room.findUnique({ where: { id: String(req.params.id) } });
    if (!room) throw new HttpError(404, 'Room not found');
    if (req.user!.role !== 'admin' && room.hostId !== req.user!.id) {
      throw new HttpError(403, 'Only the host, or the admin, can close this room');
    }
    await db.room.delete({ where: { id: room.id } });
    hub.close(room.id);
    res.status(204).end();
  });

  return router;
}
