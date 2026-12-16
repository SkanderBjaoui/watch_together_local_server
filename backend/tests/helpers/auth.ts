import request from 'supertest';
import type { Express } from 'express';
import { createApp, type AppDeps } from '../../src/app';
import { createUser } from '../../src/services/auth';
import { createTestDb } from './app';

export const PASSWORD = 'password123';

/** App on a fresh database with an admin "owner" and a member "friend". */
export async function makeApp(deps: Partial<Omit<AppDeps, 'db'>> = {}) {
  const db = await createTestDb();
  const owner = await createUser(db, { username: 'owner', displayName: 'Owner', password: PASSWORD, role: 'admin' });
  const friend = await createUser(db, { username: 'friend', displayName: 'Friend', password: PASSWORD, role: 'member' });
  const app = createApp({ db, ...deps });
  return { db, app, owner, friend };
}

/** Logs in and returns the Cookie header to send with later requests. */
export async function loginAs(app: Express, username: string, password = PASSWORD): Promise<string> {
  const res = await request(app).post('/api/auth/login').send({ username, password });
  if (res.status !== 200) throw new Error(`login failed: ${res.status}`);
  return (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
}
