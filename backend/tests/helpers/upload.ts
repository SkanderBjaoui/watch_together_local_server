import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import type { Express } from 'express';
import type { AppDeps } from '../../src/app';
import type { Db } from '../../src/db';
import { setStorageRoot } from '../../src/storage/paths';
import { loginAs, makeApp } from './auth';
import { tempDir } from './media';

/** App with its own storage folder and both users signed in. */
export async function makeLibrary(deps: Partial<Omit<AppDeps, 'db'>> = {}) {
  const t = await makeApp(deps);
  const root = tempDir('wt-store-');
  mkdirSync(root, { recursive: true });
  await setStorageRoot(t.db, root);
  return {
    ...t,
    root,
    ownerCookie: await loginAs(t.app, 'owner'),
    friendCookie: await loginAs(t.app, 'friend'),
  };
}

export const createSession = (app: Express, cookie: string, file: { filename: string; size: number }, displayName = 'My Film') =>
  request(app)
    .post('/api/uploads')
    .set('Cookie', cookie)
    .send({ ...file, lastModified: 1, metadata: { displayName } });

export const sendChunk = (app: Express, cookie: string, id: string, offset: number, data: Buffer) =>
  request(app)
    .put(`/api/uploads/${id}/chunk?offset=${offset}`)
    .set('Cookie', cookie)
    .set('Content-Type', 'application/octet-stream')
    .send(data);

/** Uploads a file from disk in one piece and returns the movie, or throws. */
export async function uploadFile(app: Express, cookie: string, file: string, displayName = 'My Film', filename = path.basename(file)) {
  const data = readFileSync(file);
  const session = await createSession(app, cookie, { filename, size: data.length }, displayName);
  if (session.status !== 200) throw new Error(`create: ${session.status} ${session.body.error}`);
  const chunk = await sendChunk(app, cookie, session.body.uploadId, 0, data);
  if (chunk.status !== 200) throw new Error(`chunk: ${chunk.status}`);
  const done = await request(app).post(`/api/uploads/${session.body.uploadId}/complete`).set('Cookie', cookie);
  if (done.status !== 201) throw new Error(`complete: ${done.status} ${done.body.error}`);
  return done.body;
}

export const countMovies = (db: Db) => db.movie.count();
