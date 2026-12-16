import express, { Router } from 'express';
import type { Db } from './db';
import { createFrontendProxy } from './frontendProxy';
import { errorHandler, HttpError } from './middleware/errors';
import { checkOrigin } from './middleware/origin';
import { authRoutes } from './routes/auth';
import { mediaRoutes } from './routes/media';
import { movieRoutes } from './routes/movies';
import { uploadRoutes } from './routes/uploads';
import { userRoutes } from './routes/users';
import { uploadService, type OpenWriter } from './services/uploads';

export interface AppDeps {
  db: Db;
  /** Where Next.js listens. Without it only the API is served. */
  frontendUrl?: string;
  /** How upload chunks are written; tests swap it to simulate a full disk. */
  openWriter?: OpenWriter;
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

  const api = Router();
  api.use(express.json({ limit: '100kb' }));
  api.use(checkOrigin);
  api.get('/health', (_req, res) => void res.json({ ok: true }));
  api.use('/auth', authRoutes(deps.db));
  api.use('/users', userRoutes(deps.db));
  api.use('/uploads', uploadRoutes(deps.db, uploads));
  api.use('/movies', movieRoutes(deps.db));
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
