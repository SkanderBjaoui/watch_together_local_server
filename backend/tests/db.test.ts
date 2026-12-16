import { beforeEach, describe, expect, it } from 'vitest';
import { createTestDb } from './helpers/app';

let db: Awaited<ReturnType<typeof createTestDb>>;
let userId: string;
let a: { id: string };
let b: { id: string };
let subA: { id: string };

const movie = (displayName: string) => ({
  displayName,
  originalFilename: `${displayName}.mp4`,
  storagePath: `Movies/${displayName}.mp4`,
  duration: 60,
  fileSize: 1000n,
  mimeType: 'video/mp4',
  playback: 'direct',
});

beforeEach(async () => {
  db = await createTestDb();
  userId = (await db.user.create({ data: { username: 'u', passwordHash: 'x', displayName: 'U' } })).id;
  a = await db.movie.create({ data: movie('a') });
  b = await db.movie.create({ data: movie('b') });
  subA = await db.subtitle.create({
    data: { movieId: a.id, displayName: 'English', originalFilename: 'a.srt', storagePath: 'Subtitles/a.vtt', format: 'srt' },
  });
});

describe('subtitle preferences', () => {
  it('cannot be created pointing at another movie’s subtitle', async () => {
    await expect(
      db.userMoviePreference.create({ data: { userId, movieId: b.id, selectedSubtitleId: subA.id } }),
    ).rejects.toThrow();
  });

  it('cannot be changed to point at another movie’s subtitle', async () => {
    const pref = await db.userMoviePreference.create({ data: { userId, movieId: b.id } });
    await expect(
      db.userMoviePreference.update({ where: { id: pref.id }, data: { selectedSubtitleId: subA.id } }),
    ).rejects.toThrow();
  });

  it('is cleared when the subtitle is deleted', async () => {
    const pref = await db.userMoviePreference.create({ data: { userId, movieId: a.id, selectedSubtitleId: subA.id } });
    await db.subtitle.delete({ where: { id: subA.id } });
    expect((await db.userMoviePreference.findUnique({ where: { id: pref.id } }))!.selectedSubtitleId).toBeNull();
  });
});

describe('deleting a movie', () => {
  it('removes its preferences and leaves rooms with no movie', async () => {
    await db.userMoviePreference.create({ data: { userId, movieId: a.id, selectedSubtitleId: subA.id } });
    const room = await db.room.create({ data: { name: 'r', inviteCode: 'c', hostId: userId, movieId: a.id } });
    await db.movie.delete({ where: { id: a.id } });
    expect(await db.userMoviePreference.count({ where: { movieId: a.id } })).toBe(0);
    expect(await db.subtitle.count()).toBe(0);
    expect((await db.room.findUnique({ where: { id: room.id } }))!.movieId).toBeNull();
  });
});
