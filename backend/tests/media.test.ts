import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { setStorageRoot } from '../src/storage/paths';
import { loginAs, makeApp } from './helpers/auth';
import { tempDir } from './helpers/media';

let t: Awaited<ReturnType<typeof makeApp>>;
let cookie: string;
let movieId: string;
const bytes = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 251));
const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

const buffer = (res: request.Response, done: (e: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => done(null, Buffer.concat(chunks)));
};

beforeEach(async () => {
  t = await makeApp();
  const root = tempDir();
  await setStorageRoot(t.db, root);
  mkdirSync(path.join(root, 'Movies'), { recursive: true });
  writeFileSync(path.join(root, 'Movies', 'm.mp4'), bytes);
  const movie = await t.db.movie.create({
    data: {
      displayName: 'M',
      originalFilename: 'm.mp4',
      storagePath: 'Movies/m.mp4',
      duration: 1,
      fileSize: 1000n,
      mimeType: 'video/mp4',
      playback: 'direct',
    },
  });
  movieId = movie.id;
  cookie = await loginAs(t.app, 'friend');
});

describe('movie streaming', () => {
  const get = (range?: string) => {
    const req = request(t.app).get(`/media/movies/${movieId}`).set('Cookie', cookie).buffer(true).parse(buffer);
    return range ? req.set('Range', range) : req;
  };

  it('needs a session', async () => {
    await request(t.app).get(`/media/movies/${movieId}`).expect(401);
  });

  it('serves a byte range', async () => {
    const res = await get('bytes=100-199').expect(206);
    expect(res.headers['content-range']).toBe('bytes 100-199/1000');
    expect(res.headers['content-length']).toBe('100');
    expect(res.headers['content-type']).toBe('video/mp4');
    expect(res.headers['cache-control']).toContain('private');
    expect(res.body.equals(bytes.subarray(100, 200))).toBe(true);
  });

  it('serves the whole file without a range', async () => {
    const res = await get().expect(200);
    expect(res.headers['accept-ranges']).toBe('bytes');
    expect(res.body.equals(bytes)).toBe(true);
  });

  it('answers 416 past the end', async () => {
    const res = await get('bytes=5000-').expect(416);
    expect(res.headers['content-range']).toBe('bytes */1000');
  });

  it('serves the prepared copy when there is one', async () => {
    const root = (await t.db.setting.findUnique({ where: { key: 'storageRoot' } }))!.value;
    writeFileSync(path.join(root, 'Movies', 'm.prepared.mp4'), 'prepared');
    await t.db.movie.update({ where: { id: movieId }, data: { preparedPath: 'Movies/m.prepared.mp4', playback: 'ready' } });
    const res = await get().expect(200);
    expect(res.body.toString()).toBe('prepared');
  });

  it('answers 404 for an unknown id or a missing file, without showing paths', async () => {
    await request(t.app).get('/media/movies/nope').set('Cookie', cookie).expect(404);
    await t.db.movie.update({ where: { id: movieId }, data: { storagePath: 'Movies/gone.mp4' } });
    const res = await request(t.app).get(`/media/movies/${movieId}`).set('Cookie', cookie).expect(404);
    expect(JSON.stringify(res.body)).not.toContain('wt-');
  });
});

describe('avatars', () => {
  it('accepts a real image and serves it to signed-in users only', async () => {
    await request(t.app).put('/api/users/me/avatar').set('Cookie', cookie).attach('file', png, 'me.png').expect(200);
    const res = await request(t.app).get(`/media/avatars/${t.friend.id}`).set('Cookie', cookie).buffer(true).parse(buffer).expect(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.body.equals(png)).toBe(true);
    await request(t.app).get(`/media/avatars/${t.friend.id}`).expect(401);
  });

  it('refuses a file that only claims to be an image', async () => {
    await request(t.app)
      .put('/api/users/me/avatar')
      .set('Cookie', cookie)
      .attach('file', Buffer.from('<script>'), { filename: 'x.png', contentType: 'image/png' })
      .expect(415);
  });
});
