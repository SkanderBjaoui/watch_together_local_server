import { createHash, randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import { parse } from 'cookie';
import { z } from 'zod';
import type { Role, UserDto } from '@wt/shared';
import type { Db } from '../db';
import { HttpError } from '../middleware/errors';

export const SESSION_COOKIE = 'wt_session';
export const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const RENEW_AFTER_MS = 60 * 60 * 1000;

export interface SessionUser {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  avatar: string | null;
}

export const passwordSchema = z.string().min(8, 'must be at least 8 characters').max(200);
export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_.-]{2,32}$/, 'use 2 to 32 letters, numbers, dot, dash or underscore');
export const displayNameSchema = z.string().trim().min(1).max(60);

export const hashPassword = (password: string) => argon2.hash(password, { type: argon2.argon2id });

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  return argon2.verify(hash, password).catch(() => false);
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export const toSessionUser = (u: {
  id: string;
  username: string;
  displayName: string;
  role: string;
  avatar: string | null;
}): SessionUser => ({
  id: u.id,
  username: u.username,
  displayName: u.displayName,
  role: u.role as Role,
  avatar: u.avatar,
});

export const toUserDto = (u: SessionUser): UserDto => ({
  id: u.id,
  username: u.username,
  displayName: u.displayName,
  role: u.role,
  hasAvatar: Boolean(u.avatar),
});

export async function createUser(
  db: Db,
  input: { username: string; displayName: string; password: string; role: Role },
): Promise<SessionUser> {
  const username = usernameSchema.parse(input.username);
  const passwordHash = await hashPassword(passwordSchema.parse(input.password));
  if (await db.user.findUnique({ where: { username } })) throw new HttpError(409, 'That username is taken');
  const user = await db.user.create({
    data: { username, passwordHash, displayName: displayNameSchema.parse(input.displayName), role: input.role },
  });
  return toSessionUser(user);
}

export async function createSession(db: Db, userId: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db.session.create({
    data: { tokenHash: sha256(token), userId, expiresAt: new Date(Date.now() + SESSION_MS) },
  });
  return token;
}

export function sessionToken(cookieHeader: string | undefined): string | null {
  return cookieHeader ? (parse(cookieHeader)[SESSION_COOKIE] ?? null) : null;
}

/** Looks up a session and slides its expiry forward. `renewed` means the cookie should be re-sent. */
export async function resolveSession(db: Db, cookieHeader: string | undefined) {
  const token = sessionToken(cookieHeader);
  if (!token) return null;
  const session = await db.session.findUnique({ where: { tokenHash: sha256(token) }, include: { user: true } });
  if (!session || session.expiresAt.getTime() <= Date.now()) return null;
  const renewed = Date.now() - session.lastSeenAt.getTime() > RENEW_AFTER_MS;
  if (renewed) {
    await db.session.updateMany({
      where: { tokenHash: session.tokenHash },
      data: { lastSeenAt: new Date(), expiresAt: new Date(Date.now() + SESSION_MS) },
    });
  }
  return { user: toSessionUser(session.user), token, renewed };
}

export async function getSessionUser(db: Db, cookieHeader: string | undefined): Promise<SessionUser | null> {
  return (await resolveSession(db, cookieHeader))?.user ?? null;
}

export async function destroySession(db: Db, token: string): Promise<void> {
  await db.session.deleteMany({ where: { tokenHash: sha256(token) } });
}

export async function destroyOtherSessions(db: Db, userId: string, keepToken: string | null): Promise<void> {
  await db.session.deleteMany({
    where: { userId, ...(keepToken ? { tokenHash: { not: sha256(keepToken) } } : {}) },
  });
}
