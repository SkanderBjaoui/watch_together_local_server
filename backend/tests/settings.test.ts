import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { parseTailscale } from '../src/services/status';
import { tempDir } from './helpers/media';
import { makeLibrary } from './helpers/upload';

let t: Awaited<ReturnType<typeof makeLibrary>>;
let movieId: string;
beforeEach(async () => {
  t = await makeLibrary();
  mkdirSync(path.join(t.root, 'Movies'), { recursive: true });
  writeFileSync(path.join(t.root, 'Movies/a.mp4'), 'film bytes');
  movieId = (
    await t.db.movie.create({
      data: {
        displayName: 'A',
        originalFilename: 'a.mp4',
        storagePath: 'Movies/a.mp4',
        duration: 10,
        fileSize: 10n,
        mimeType: 'video/mp4',
        playback: 'direct',
      },
    })
  ).id;
});

const status = (cookie: string) => request(t.app).get('/api/settings/status').set('Cookie', cookie).expect(200);
const change = (body: object, cookie = t.ownerCookie) => request(t.app).put('/api/settings').set('Cookie', cookie).send(body);

describe('status', () => {
  it('shows the folder to the admin only', async () => {
    const admin = (await status(t.ownerCookie)).body;
    expect(admin.storage).toMatchObject({ folder: t.root, usedBytes: 10 });
    expect(admin.storage.freeBytes).toBeGreaterThan(0);
    expect(admin.server.ffmpeg).toBeTruthy();
    expect(admin.conversionEnabled).toBe(true);
    const member = await status(t.friendCookie);
    expect(member.body.storage.folder).toBeUndefined();
    expect(JSON.stringify(member.body)).not.toContain(path.basename(t.root));
  });

  it('requires signing in', async () => {
    await request(t.app).get('/api/settings/status').expect(401);
  });
});

describe('changing settings', () => {
  it('member cannot change settings', async () => {
    await change({ conversionEnabled: false }, t.friendCookie).expect(403);
  });

  it('switches conversion off', async () => {
    await change({ conversionEnabled: false }).expect(200);
    expect((await status(t.ownerCookie)).body.conversionEnabled).toBe(false);
    await request(t.app).post(`/api/movies/${movieId}/convert`).set('Cookie', t.ownerCookie).send({ preset: 'full' }).expect(403);
  });

  it('folder missing files is refused', async () => {
    const res = await change({ storageFolder: tempDir('wt-empty-') }).expect(400);
    expect(res.body.error).toContain('1 file');
    expect((await status(t.ownerCookie)).body.storage.folder).toBe(t.root);
  });

  it('refuses a folder that is not there or not absolute', async () => {
    await change({ storageFolder: 'films' }).expect(400);
    await change({ storageFolder: path.join(t.root, 'nope') }).expect(400);
    await change({ storageFolder: path.join(t.root, 'Movies/a.mp4') }).expect(400);
  });

  it('moved folder is accepted and media still streams', async () => {
    const moved = tempDir('wt-moved-');
    cpSync(t.root, moved, { recursive: true });
    await change({ storageFolder: moved }).expect(200);
    rmSync(t.root, { recursive: true });
    const res = await request(t.app).get(`/media/movies/${movieId}`).set('Cookie', t.ownerCookie).buffer(true).expect(200);
    expect(res.body.toString()).toBe('film bytes');
  });
});

describe('parseTailscale', () => {
  it('reads a running machine', () => {
    const json = JSON.stringify({ BackendState: 'Running', Self: { DNSName: 'movie-pc.tail1234.ts.net.' } });
    expect(parseTailscale(json)).toEqual({ running: true, url: 'https://movie-pc.tail1234.ts.net' });
  });

  it('has no address when stopped', () => {
    const json = JSON.stringify({ BackendState: 'Stopped', Self: { DNSName: 'movie-pc.tail1234.ts.net.' } });
    expect(parseTailscale(json)).toEqual({ running: false, url: null });
  });

  it('shrugs off garbage', () => {
    for (const text of ['', 'not json', 'null', '[]', '{"Self":5}']) {
      expect(parseTailscale(text)).toEqual({ running: false, url: null });
    }
  });
});
