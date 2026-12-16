import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { Writable } from 'node:stream';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cleanupStaleUploads } from '../src/services/uploads';
import { makeVideo, tempDir } from './helpers/media';
import { countMovies, createSession, makeLibrary, sendChunk, uploadFile } from './helpers/upload';

let video: string;
let data: Buffer;
beforeAll(() => {
  video = makeVideo(path.join(tempDir(), 'clip.mp4'), { seconds: 2 });
  data = readFileSync(video);
});

let diskFull = false;
const openWriter = (file: string): Writable =>
  diskFull
    ? new Writable({ write: (_c, _e, done) => done(Object.assign(new Error('no space'), { code: 'ENOSPC' })) })
    : createWriteStream(file, { flags: 'a' });

let t: Awaited<ReturnType<typeof makeLibrary>>;
beforeEach(async () => {
  diskFull = false;
  t = await makeLibrary({ openWriter });
});

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const start = async (size = data.length, filename = 'clip.mp4') =>
  (await createSession(t.app, t.friendCookie, { filename, size })).body.uploadId as string;
const complete = (id: string, cookie = t.friendCookie) =>
  request(t.app).post(`/api/uploads/${id}/complete`).set('Cookie', cookie);

describe('uploading', () => {
  it('assembles three chunks into an identical file', async () => {
    const id = await start();
    const third = Math.ceil(data.length / 3);
    for (let offset = 0; offset < data.length; offset += third) {
      const res = await sendChunk(t.app, t.friendCookie, id, offset, data.subarray(offset, offset + third));
      expect(res.body.received).toBe(Math.min(offset + third, data.length));
    }
    const res = await complete(id).expect(201);
    expect(res.body).toMatchObject({ displayName: 'My Film', originalFilename: 'clip.mp4', playback: 'direct', hasPoster: true });
    const movie = await t.db.movie.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(movie.storagePath).toMatch(/^Movies\/[a-z0-9]+\.mp4$/);
    expect(sha(readFileSync(path.join(t.root, movie.storagePath)))).toBe(sha(data));
    expect(readdirSync(path.join(t.root, 'Temp'))).toEqual([]);
    expect(await t.db.uploadSession.count()).toBe(0);
  });

  it('answers 409 with the real offset when a chunk is out of place', async () => {
    const id = await start();
    await sendChunk(t.app, t.friendCookie, id, 0, data.subarray(0, 100)).expect(200);
    const res = await sendChunk(t.app, t.friendCookie, id, 500, data.subarray(500, 600)).expect(409);
    expect(res.body.received).toBe(100);
  });

  it('refuses more bytes than were announced', async () => {
    const id = await start(100);
    await sendChunk(t.app, t.friendCookie, id, 0, data.subarray(0, 200)).expect(400);
  });

  it('keeps the old offset after a connection drops mid-chunk', async () => {
    const id = await start();
    await sendChunk(t.app, t.friendCookie, id, 0, data.subarray(0, 100)).expect(200);
    const server = t.app.listen(0);
    const port = (server.address() as AddressInfo).port;
    await new Promise<void>((resolve) => {
      const req = httpRequest({
        port,
        method: 'PUT',
        path: `/api/uploads/${id}/chunk?offset=100`,
        headers: { cookie: t.friendCookie, 'content-type': 'application/octet-stream', 'content-length': data.length - 100 },
      });
      req.on('error', () => {});
      req.write(data.subarray(100, 1000), () => setTimeout(() => (req.destroy(), resolve()), 200));
    });
    await new Promise((r) => setTimeout(r, 300));
    server.close();
    const again = await createSession(t.app, t.friendCookie, { filename: 'clip.mp4', size: data.length });
    expect(again.body).toMatchObject({ uploadId: id, received: 100 });
    await sendChunk(t.app, t.friendCookie, id, 100, data.subarray(100)).expect(200);
    await complete(id).expect(201);
  });

  it('returns the same session for the same file', async () => {
    const id = await start();
    await sendChunk(t.app, t.friendCookie, id, 0, data.subarray(0, 50));
    const again = await createSession(t.app, t.friendCookie, { filename: 'clip.mp4', size: data.length });
    expect(again.body).toEqual({ uploadId: id, chunkSize: 10485760, received: 50 });
    const list = await request(t.app).get('/api/uploads').set('Cookie', t.friendCookie).expect(200);
    expect(list.body).toEqual([{ uploadId: id, filename: 'clip.mp4', size: data.length, received: 50, displayName: 'My Film' }]);
  });

  it('refuses other file types', async () => {
    await createSession(t.app, t.friendCookie, { filename: 'virus.exe', size: 10 }).expect(415);
  });

  it('refuses a text file wearing .mp4', async () => {
    const id = await start(5, 'fake.mp4');
    await sendChunk(t.app, t.friendCookie, id, 0, Buffer.from('hello'));
    await complete(id).expect(415);
    expect(await countMovies(t.db)).toBe(0);
    expect(readdirSync(path.join(t.root, 'Temp'))).toEqual([]);
  });

  it('refuses to finish an incomplete file', async () => {
    const id = await start();
    await sendChunk(t.app, t.friendCookie, id, 0, data.subarray(0, 50));
    const res = await complete(id).expect(409);
    expect(res.body.received).toBe(50);
  });

  it('never lets the filename decide where the file goes', async () => {
    const movie = await uploadFile(t.app, t.friendCookie, video, 'X', '..\\..\\Windows\\evil.mp4');
    const row = await t.db.movie.findUniqueOrThrow({ where: { id: movie.id } });
    expect(row.storagePath).toMatch(/^Movies\/[a-z0-9]+\.mp4$/);
    expect(movie.originalFilename).toBe('evil.mp4');
  });

  it('reports a full disk, keeps the upload and resumes later', async () => {
    const id = await start();
    await sendChunk(t.app, t.friendCookie, id, 0, data.subarray(0, 100)).expect(200);
    diskFull = true;
    const res = await sendChunk(t.app, t.friendCookie, id, 100, data.subarray(100)).expect(507);
    expect(res.body.error).toMatch(/disk is full/i);
    expect(await countMovies(t.db)).toBe(0);
    diskFull = false;
    await sendChunk(t.app, t.friendCookie, id, 100, data.subarray(100)).expect(200);
    await complete(id).expect(201);
  });

  it('refuses a file that cannot fit on the drive', async () => {
    const res = await createSession(t.app, t.friendCookie, { filename: 'huge.mkv', size: 500e12 }).expect(507);
    expect(res.body.error).toMatch(/space/i);
  });

  it('is private to its uploader', async () => {
    const id = await start();
    await sendChunk(t.app, t.ownerCookie, id, 0, data.subarray(0, 10)).expect(404);
    await complete(id, t.ownerCookie).expect(404);
  });

  it('can be cancelled', async () => {
    const id = await start();
    await sendChunk(t.app, t.friendCookie, id, 0, data.subarray(0, 10));
    await request(t.app).delete(`/api/uploads/${id}`).set('Cookie', t.friendCookie).expect(204);
    expect(readdirSync(path.join(t.root, 'Temp'))).toEqual([]);
  });

  it('clears abandoned uploads after a week', async () => {
    const id = await start();
    await sendChunk(t.app, t.friendCookie, id, 0, data.subarray(0, 10));
    await cleanupStaleUploads(t.db);
    expect(await t.db.uploadSession.count()).toBe(1);
    await t.db.uploadSession.updateMany({ data: { updatedAt: new Date(Date.now() - 8 * 86400_000) } });
    await cleanupStaleUploads(t.db);
    expect(await t.db.uploadSession.count()).toBe(0);
    expect(readdirSync(path.join(t.root, 'Temp'))).toEqual([]);
  });

  it('marks files the browser cannot play', async () => {
    const hevc = makeVideo(path.join(tempDir(), 'h.mp4'), { vcodec: 'libx265' });
    const movie = await uploadFile(t.app, t.friendCookie, hevc);
    expect(movie.playback).toBe('needs_convert');
    expect(movie.playbackError).toContain('hevc');
  });
});
