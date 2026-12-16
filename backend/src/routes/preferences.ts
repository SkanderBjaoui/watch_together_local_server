import { Router } from 'express';
import { z } from 'zod';
import type { MoviePrefDto, SubtitleStyle, UserSettingsDto } from '@wt/shared';
import type { Db } from '../db';
import type { UserMoviePreference, UserSettings } from '../generated/prisma/client';
import { requireAuth } from '../middleware/auth';
import { HttpError } from '../middleware/errors';

const size = z.enum(['small', 'medium', 'large']);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const background = z.enum(['none', 'semi', 'solid']);

const movieBody = z.object({
  selectedSubtitleId: z.string().max(64).nullable().optional(),
  subtitleSettings: z.object({ size, color, background }).nullable().optional(),
  lastPosition: z.number().min(0).finite().optional(),
});

const settingsBody = z
  .object({
    volume: z.number().min(0).max(1),
    muted: z.boolean(),
    playbackRate: z.number().min(0.25).max(3),
    subtitleSize: size,
    subtitleColor: color,
    subtitleBackground: background,
  })
  .partial();

const toPrefDto = (p: UserMoviePreference | null): MoviePrefDto => ({
  selectedSubtitleId: p?.selectedSubtitleId ?? null,
  subtitleSettings: p?.subtitleSettings ? (JSON.parse(p.subtitleSettings) as SubtitleStyle) : null,
  lastPosition: p?.lastPosition ?? 0,
});

const toSettingsDto = (s: UserSettings | null): UserSettingsDto => ({
  volume: s?.volume ?? 1,
  muted: s?.muted ?? false,
  playbackRate: s?.playbackRate ?? 1,
  subtitleSize: (s?.subtitleSize as UserSettingsDto['subtitleSize']) ?? 'medium',
  subtitleColor: s?.subtitleColor ?? '#ffffff',
  subtitleBackground: (s?.subtitleBackground as UserSettingsDto['subtitleBackground']) ?? 'semi',
});

/** Everything here belongs to the signed-in user and is never shared with a room. */
export function preferenceRoutes(db: Db): Router {
  const router = Router();
  router.use(requireAuth(db));

  const assertMovie = async (id: string) => {
    if (!(await db.movie.findUnique({ where: { id }, select: { id: true } }))) throw new HttpError(404, 'Film not found');
  };

  router.get('/movies/:movieId', async (req, res) => {
    const movieId = String(req.params.movieId);
    await assertMovie(movieId);
    const key = { userId_movieId: { userId: req.user!.id, movieId } };
    res.json(toPrefDto(await db.userMoviePreference.findUnique({ where: key })));
  });

  router.put('/movies/:movieId', async (req, res) => {
    const movieId = String(req.params.movieId);
    await assertMovie(movieId);
    const body = movieBody.parse(req.body);
    if (body.selectedSubtitleId) {
      const subtitle = await db.subtitle.findUnique({ where: { id: body.selectedSubtitleId } });
      if (subtitle?.movieId !== movieId) throw new HttpError(400, 'That subtitle belongs to another film');
    }
    const data = {
      selectedSubtitleId: body.selectedSubtitleId,
      lastPosition: body.lastPosition,
      subtitleSettings:
        body.subtitleSettings === undefined
          ? undefined
          : body.subtitleSettings && JSON.stringify(body.subtitleSettings),
    };
    const saved = await db.userMoviePreference.upsert({
      where: { userId_movieId: { userId: req.user!.id, movieId } },
      create: { userId: req.user!.id, movieId, ...data },
      update: data,
    });
    res.json(toPrefDto(saved));
  });

  router.get('/settings', async (req, res) => {
    res.json(toSettingsDto(await db.userSettings.findUnique({ where: { userId: req.user!.id } })));
  });

  router.put('/settings', async (req, res) => {
    const data = settingsBody.parse(req.body);
    const saved = await db.userSettings.upsert({
      where: { userId: req.user!.id },
      create: { userId: req.user!.id, ...data },
      update: data,
    });
    res.json(toSettingsDto(saved));
  });

  return router;
}
