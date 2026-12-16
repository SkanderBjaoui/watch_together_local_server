import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db';
import { requireAuth, setSessionCookie } from '../middleware/auth';
import { HttpError } from '../middleware/errors';
import { limiter } from '../middleware/rateLimit';
import {
  createSession,
  destroyOtherSessions,
  destroySession,
  hashPassword,
  passwordSchema,
  SESSION_COOKIE,
  sessionToken,
  toSessionUser,
  toUserDto,
  verifyPassword,
} from '../services/auth';

const loginBody = z.object({ username: z.string().trim().toLowerCase().max(64), password: z.string().max(200) });
const passwordBody = z.object({ currentPassword: z.string().max(200), newPassword: passwordSchema });

export function authRoutes(db: Db): Router {
  const router = Router();
  // Verified against when the username is unknown, so both failures take as long.
  const dummyHash = hashPassword('not-a-real-password');
  const loginLimit = limiter({
    limit: 10,
    windowMs: 15 * 60 * 1000,
    onlyFailures: true,
    key: (req) => String(req.body?.username ?? '').trim().toLowerCase(),
  });

  router.post('/login', loginLimit, async (req, res) => {
    const { username, password } = loginBody.parse(req.body);
    const user = await db.user.findUnique({ where: { username } });
    const ok = await verifyPassword(user?.passwordHash ?? (await dummyHash), password);
    if (!user || !ok) throw new HttpError(401, 'Wrong username or password');
    await db.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    setSessionCookie(res, await createSession(db, user.id));
    res.json({ user: toUserDto(toSessionUser(user)) });
  });

  router.post('/logout', async (req, res) => {
    const token = sessionToken(req.headers.cookie);
    if (token) await destroySession(db, token);
    res.clearCookie(SESSION_COOKIE, { httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
    res.status(204).end();
  });

  router.get('/me', requireAuth(db), (req, res) => {
    res.json({ user: toUserDto(req.user!) });
  });

  router.post('/password', requireAuth(db), async (req, res) => {
    const { currentPassword, newPassword } = passwordBody.parse(req.body);
    const user = await db.user.findUniqueOrThrow({ where: { id: req.user!.id } });
    if (!(await verifyPassword(user.passwordHash, currentPassword))) {
      throw new HttpError(400, 'Current password is wrong');
    }
    await db.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(newPassword) } });
    await destroyOtherSessions(db, user.id, sessionToken(req.headers.cookie));
    res.status(204).end();
  });

  return router;
}
