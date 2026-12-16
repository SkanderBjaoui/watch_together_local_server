import express, { Router } from 'express';
import type { Db } from './db';
import { errorHandler, HttpError } from './middleware/errors';
import { checkOrigin } from './middleware/origin';
import { authRoutes } from './routes/auth';
import { userRoutes } from './routes/users';

export interface AppDeps {
  db: Db;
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

  const api = Router();
  api.use(express.json({ limit: '100kb' }));
  api.use(checkOrigin);
  api.get('/health', (_req, res) => void res.json({ ok: true }));
  api.use('/auth', authRoutes(deps.db));
  api.use('/users', userRoutes(deps.db));
  api.use(() => {
    throw new HttpError(404, 'Not found');
  });
  app.use('/api', api);

  app.use(errorHandler);
  return app;
}
