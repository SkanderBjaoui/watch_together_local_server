import type { RequestHandler, Response } from 'express';
import type { Db } from '../db';
import { resolveSession, SESSION_COOKIE, SESSION_MS, type SessionUser } from '../services/auth';
import { HttpError } from './errors';

declare global {
  namespace Express {
    interface Request {
      user?: SessionUser;
    }
  }
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_MS,
  });
}

export function requireAuth(db: Db): RequestHandler {
  return async (req, res, next) => {
    const session = await resolveSession(db, req.headers.cookie);
    if (!session) throw new HttpError(401, 'Please sign in');
    if (session.renewed) setSessionCookie(res, session.token);
    req.user = session.user;
    next();
  };
}

/** Use after requireAuth. */
export const requireAdmin: RequestHandler = (req, _res, next) => {
  if (req.user?.role !== 'admin') throw new HttpError(403, 'Only the admin can do that');
  next();
};
