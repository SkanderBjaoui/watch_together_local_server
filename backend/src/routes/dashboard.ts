import { Router } from 'express';
import type { DashboardDto } from '@wt/shared';
import type { Db } from '../db';
import { requireAuth } from '../middleware/auth';
import { toMovieDto } from '../services/movies';
import type { RoomHub } from '../services/rooms';
import { roomInclude, toRoomDto } from './rooms';

const LIMIT = 12;

export function dashboardRoutes(db: Db, hub: RoomHub): Router {
  const router = Router();
  router.use(requireAuth(db));

  router.get('/', async (req, res) => {
    const userId = req.user!.id;
    const include = roomInclude(userId);
    const [watched, added, mine, active] = await Promise.all([
      db.userMoviePreference.findMany({
        where: { userId, lastPosition: { gt: 0 } },
        include: { movie: true },
        orderBy: { updatedAt: 'desc' },
        take: 100,
      }),
      db.movie.findMany({ orderBy: { createdAt: 'desc' }, take: LIMIT }),
      db.room.findMany({ where: { members: { some: { userId } } }, include, orderBy: { lastUpdatedAt: 'desc' }, take: 5 }),
      db.room.findFirst({ where: { id: { in: hub.activeRoomIds() } }, include, orderBy: { lastUpdatedAt: 'desc' } }),
    ]);

    const body: DashboardDto = {
      continueWatching: watched
        .filter((p) => p.lastPosition > p.movie.duration * 0.01 && p.lastPosition < p.movie.duration * 0.95)
        .slice(0, LIMIT)
        .map((p) => ({ movie: toMovieDto(p.movie), position: p.lastPosition })),
      recentlyAdded: added.map(toMovieDto),
      recentlyWatched: watched.slice(0, LIMIT).map((p) => toMovieDto(p.movie)),
      recentRooms: mine.map((room) => toRoomDto(room, hub)),
      activeRoom: active ? toRoomDto(active, hub) : null,
    };
    res.json(body);
  });

  return router;
}
