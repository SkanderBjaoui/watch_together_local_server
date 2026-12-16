import express, { Router } from 'express';
import type { Db } from './db';
import { createFrontendProxy } from './frontendProxy';
import { errorHandler, HttpError } from './middleware/errors';
import { checkOrigin } from './middleware/origin';
import { authRoutes } from './routes/auth';
import { dashboardRoutes } from './routes/dashboard';
import { mediaRoutes } from './routes/media';
import { movieRoutes } from './routes/movies';
import { preferenceRoutes } from './routes/preferences';
import { roomRoutes } from './routes/rooms';
import { settingsRoutes } from './routes/settings';
import { subtitleRoutes } from './routes/subtitles';
import { uploadRoutes } from './routes/uploads';
import { userRoutes } from './routes/users';
import { prepareQueue } from './services/prepare';
import { roomHub } from './services/rooms';
import { uploadService, type OpenWriter } from './services/uploads';

export interface AppDeps {
  db: Db;
  /** Where Next.js listens. Without it only the API is served. */
  frontendUrl?: string;
  /** How upload chunks are written; tests swap it to simulate a full disk. */
  openWriter?: OpenWriter;
  /** Free bytes on the drive holding a folder; tests swap it to simulate a full disk. */
  freeSpace?: (dir: string) => Promise<number>;
}

export function createApp(deps: AppDeps) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });

  const uploads = uploadService(deps.db, deps.openWriter);
  app.locals.uploads = uploads;
  const prepare = prepareQueue(deps.db, deps.freeSpace);
  app.locals.prepare = prepare;
  // Films that only need repackaging are prepared as soon as they arrive.
  uploads.onMovieAdded((movie) => {
    if (movie.playback === 'preparing') void prepare.enqueue(movie.id, 'remux').catch(console.error);
  });

  const rooms = roomHub(deps.db);
  app.locals.rooms = rooms;
  prepare.onFileChanged((movie) => rooms.fileChanged(movie));

  const api = Router();
  api.use(express.json({ limit: '100kb' }));
  api.use(checkOrigin);
  api.get('/health', (_req, res) => void res.json({ ok: true }));
  api.use('/auth', authRoutes(deps.db));
  api.use('/users', userRoutes(deps.db));
  api.use('/uploads', uploadRoutes(deps.db, uploads));
  api.use('/movies', movieRoutes(deps.db, prepare, rooms));
  api.use('/rooms', roomRoutes(deps.db, rooms));
  api.use('/me', preferenceRoutes(deps.db));
  api.use('/dashboard', dashboardRoutes(deps.db, rooms));
  api.use('/settings', settingsRoutes(deps.db));
  api.use(subtitleRoutes(deps.db));
  api.use(() => {
    throw new HttpError(404, 'Not found');
  });
  app.use('/api', api);

  const media = Router();
  media.use(mediaRoutes(deps.db));
  media.use(() => {
    throw new HttpError(404, 'Not found');
  });
  app.use('/media', media);

  if (deps.frontendUrl) {
    const proxy = createFrontendProxy(deps.frontendUrl);
    app.locals.frontendUpgrade = proxy.upgrade;
    app.use(proxy);
  }

  app.use(errorHandler);
  return app;
}
