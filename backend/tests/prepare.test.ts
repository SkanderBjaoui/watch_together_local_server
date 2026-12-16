import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildArgs, prepareQueue, recoverPreparations } from '../src/services/prepare';
import { probe, type ProbeResult } from '../src/services/probe';
import type { roomHub } from '../src/services/rooms';
import { makeVideo, tempDir } from './helpers/media';
import { makeLibrary, uploadFile } from './helpers/upload';

const info: ProbeResult = {
  duration: 10,
  container: 'matroska',
  videoCodec: 'h264',
  audioCodec: 'ac3',
  pixelFormat: 'yuv420p',
  audioTracks: [
    { index: 1, codec: 'aac', isDefault: false },
    { index: 2, codec: 'ac3', isDefault: true },
  ],
};

const after = (args: string[], flag: string) => args[args.indexOf(flag) + 1];

describe('buildArgs', () => {
  it('remuxes: copies video, takes the default audio track, converts non-AAC sound', () => {
    const args = buildArgs('in.mkv', 'out.part', info, 'remux', 'libx264');
    expect(after(args, '-c:v')).toBe('copy');
    expect(args.filter((_a, i) => args[i - 1] === '-map')).toEqual(['0:V:0', '0:2']);
    expect(after(args, '-c:a')).toBe('aac');
    expect(args).toContain('+faststart');
    expect(args).toContain('-sn');
    expect(args.indexOf('-format_whitelist')).toBeLessThan(args.indexOf('-i'));
  });

  it('copies AAC sound untouched', () => {
    const args = buildArgs('in.mkv', 'out.part', { ...info, audioTracks: [{ index: 1, codec: 'aac', isDefault: true }] }, 'remux', 'libx264');
    expect(after(args, '-c:a')).toBe('copy');
  });

  it('converts to a smaller 8-bit version', () => {
    const args = buildArgs('in.mkv', 'out.part', info, 'small', 'h264_nvenc');
    expect(after(args, '-c:v')).toBe('h264_nvenc');
    expect(after(args, '-b:v')).toBe('4500k');
    expect(after(args, '-maxrate')).toBe('5000k');
    expect(after(args, '-pix_fmt')).toBe('yuv420p');
  });
});

let mkv: string;
let hevc: string;
beforeAll(() => {
  const dir = tempDir();
  mkv = makeVideo(path.join(dir, 'film.mkv'), { acodec: 'ac3', seconds: 2 });
  hevc = makeVideo(path.join(dir, 'hevc.mp4'), { vcodec: 'libx265', seconds: 1 });
});

let freeSpace = Number.MAX_SAFE_INTEGER;
let t: Awaited<ReturnType<typeof makeLibrary>>;
beforeEach(async () => {
  freeSpace = Number.MAX_SAFE_INTEGER;
  t = await makeLibrary({ freeSpace: async () => freeSpace });
});

const movie = (id: string) => t.db.movie.findUniqueOrThrow({ where: { id } });
const queue = () => t.app.locals.prepare as ReturnType<typeof prepareQueue>;
const sha = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');
const convert = (id: string, preset: string) =>
  request(t.app).post(`/api/movies/${id}/convert`).set('Cookie', t.friendCookie).send({ preset });

describe('repackaging after upload', () => {
  it('turns an H.264 MKV into a playable MP4 and leaves the original alone', async () => {
    const before = sha(mkv);
    const uploaded = await uploadFile(t.app, t.friendCookie, mkv);
    expect(uploaded.playback).toBe('preparing');
    await queue().idle();
    const row = await movie(uploaded.id);
    expect(row.playback).toBe('ready');
    expect(row.preparedPath).toBe(`Movies/${row.id}.prepared.mp4`);
    expect(await probe(path.join(t.root, row.preparedPath!))).toMatchObject({ videoCodec: 'h264', audioCodec: 'aac' });
    expect(sha(path.join(t.root, row.storagePath))).toBe(before);
  });

  it('leaves HEVC waiting for a manual conversion', async () => {
    const uploaded = await uploadFile(t.app, t.friendCookie, hevc);
    await queue().idle();
    expect(await movie(uploaded.id)).toMatchObject({ playback: 'needs_convert', preparedPath: null });
  });

  it('says so when there is no room, leaving nothing behind, and can retry later', async () => {
    freeSpace = 10;
    const uploaded = await uploadFile(t.app, t.friendCookie, mkv);
    await queue().idle();
    let row = await movie(uploaded.id);
    expect(row.playback).toBe('failed');
    expect(row.playbackError).toMatch(/space/i);
    expect(readdirSync(path.join(t.root, 'Movies'))).toEqual([path.basename(row.storagePath)]);

    freeSpace = Number.MAX_SAFE_INTEGER;
    await convert(uploaded.id, 'remux').expect(202);
    await queue().idle();
    row = await movie(uploaded.id);
    expect(row).toMatchObject({ playback: 'ready', playbackError: null });
  });
});

describe('manual conversion', () => {
  it('makes a smaller playable version', async () => {
    const uploaded = await uploadFile(t.app, t.friendCookie, hevc);
    await convert(uploaded.id, 'small').expect(202);
    await queue().idle();
    const row = await movie(uploaded.id);
    expect(row.playback).toBe('ready');
    expect((await probe(path.join(t.root, row.preparedPath!))).videoCodec).toBe('h264');
  });

  it('refuses a remux that would not play, and conversion when it is switched off', async () => {
    const uploaded = await uploadFile(t.app, t.friendCookie, hevc);
    await convert(uploaded.id, 'remux').expect(400);
    await t.db.setting.create({ data: { key: 'conversionEnabled', value: 'false' } });
    await convert(uploaded.id, 'full').expect(403);
  });

  it('lets the prepared copy be removed to free space', async () => {
    const uploaded = await uploadFile(t.app, t.friendCookie, mkv);
    await queue().idle();
    const res = await request(t.app).delete(`/api/movies/${uploaded.id}/prepared`).set('Cookie', t.friendCookie).expect(200);
    expect(res.body.playback).toBe('needs_convert');
    expect(readdirSync(path.join(t.root, 'Movies')).filter((f) => f.includes('prepared'))).toEqual([]);
  });

  it('runs one job at a time', async () => {
    const first = await uploadFile(t.app, t.friendCookie, hevc, 'A');
    const second = await uploadFile(t.app, t.friendCookie, hevc, 'B', 'b.mp4');
    await convert(first.id, 'full').expect(202);
    await convert(second.id, 'full').expect(202);
    const rows = [await movie(first.id), await movie(second.id)];
    expect(rows.map((r) => r.playback)).toEqual(['preparing', 'preparing']);
    let overlapped = false;
    const watch = setInterval(() => {
      const parts = readdirSync(path.join(t.root, 'Movies')).filter((f) => f.endsWith('.part'));
      if (parts.length > 1) overlapped = true;
    }, 20);
    await queue().idle();
    clearInterval(watch);
    expect(overlapped).toBe(false);
  });
});

describe('after a restart', () => {
  it('marks unfinished jobs failed and removes half-written files', async () => {
    const uploaded = await uploadFile(t.app, t.friendCookie, hevc);
    const part = path.join(t.root, 'Movies', `${uploaded.id}.prepared.mp4.part`);
    writeFileSync(part, 'half');
    await t.db.movie.update({ where: { id: uploaded.id }, data: { playback: 'preparing' } });
    await recoverPreparations(t.db);
    expect((await movie(uploaded.id)).playback).toBe('failed');
    expect(existsSync(part)).toBe(false);
  });
});

describe('deleting during a conversion', () => {
  it('stops the job and removes every file', async () => {
    const long = makeVideo(path.join(tempDir(), 'long.mp4'), { vcodec: 'libx265', seconds: 30 });
    const uploaded = await uploadFile(t.app, t.friendCookie, long);
    await convert(uploaded.id, 'full').expect(202);
    await new Promise((r) => setTimeout(r, 200));
    await request(t.app).delete(`/api/movies/${uploaded.id}`).set('Cookie', t.friendCookie).expect(204);
    await queue().idle();
    expect(readdirSync(path.join(t.root, 'Movies'))).toEqual([]);
  });
});

describe('a film that already plays', () => {
  const direct = async () => {
    const dir = tempDir();
    return uploadFile(t.app, t.friendCookie, makeVideo(path.join(dir, 'plays.mp4'), { seconds: 2 }));
  };
  const createRoom = (movieId: string) =>
    request(t.app).post('/api/rooms').set('Cookie', t.ownerCookie).send({ name: 'r', movieId });
  const hub = () => t.app.locals.rooms as ReturnType<typeof roomHub>;

  it('still plays after a smaller copy fails for lack of space', async () => {
    const film = await direct();
    freeSpace = 0;
    await convert(film.id, 'small').expect(202);
    await queue().idle();
    expect(await movie(film.id)).toMatchObject({ playback: 'direct', playbackError: expect.stringContaining('free space') });
    await createRoom(film.id).expect(201);
  });

  it('still plays after the server restarts in the middle of a copy', async () => {
    const film = await direct();
    await t.db.movie.update({ where: { id: film.id }, data: { playback: 'preparing', previousPlayback: 'direct' } });
    await recoverPreparations(t.db);
    expect((await movie(film.id)).playback).toBe('direct');
  });

  it('stays available, and in its room, while a copy is being made', async () => {
    const film = await direct();
    const room = (await createRoom(film.id).expect(201)).body;
    await t.db.movie.update({ where: { id: film.id }, data: { playback: 'preparing', previousPlayback: 'direct' } });
    const dto = await request(t.app).get(`/api/movies/${film.id}`).set('Cookie', t.ownerCookie).expect(200);
    expect(dto.body.playable).toBe(true);
    expect((await hub().load(room.id))!.state.movieId).toBe(film.id);
    await createRoom(film.id).expect(201);
  });

  it('gets a new version with each new copy, refuses the old address and reloads open rooms', async () => {
    const uploaded = await uploadFile(t.app, t.friendCookie, mkv);
    await queue().idle();
    const first = await movie(uploaded.id);
    expect(first.fileVersion).toBe(1);
    const room = (await createRoom(uploaded.id).expect(201)).body;
    const live = (await hub().load(room.id))!;
    expect(live.state.movieVersion).toBe(1);

    await convert(uploaded.id, 'small').expect(202);
    await queue().idle();
    const second = await movie(uploaded.id);
    expect(second.fileVersion).toBe(2);
    expect(second.preparedPath).not.toBe(first.preparedPath);
    expect(existsSync(path.join(t.root, first.preparedPath!))).toBe(false);
    expect(live.state.movieVersion).toBe(2);
    const get = (v: number) => request(t.app).get(`/media/movies/${uploaded.id}?v=${v}`).set('Cookie', t.ownerCookie).set('Range', 'bytes=0-9');
    await get(2).expect(206);
    await get(1).expect(409);
  }, 60_000);
});

describe('tidying after a restart', () => {
  it('leaves files it did not make', async () => {
    const movies = path.join(t.root, 'Movies');
    mkdirSync(movies, { recursive: true });
    const theirs = path.join(movies, 'holiday.mkv.part');
    const ours = path.join(movies, `${'a'.repeat(32)}.prepared-3.mp4.part`);
    writeFileSync(theirs, 'x');
    writeFileSync(ours, 'x');
    await recoverPreparations(t.db);
    expect(existsSync(theirs)).toBe(true);
    expect(existsSync(ours)).toBe(false);
  });
});
