import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loginAs, PASSWORD } from './helpers/auth';
import { makeVideo, tempDir } from './helpers/media';
import { makeLibrary, uploadFile } from './helpers/upload';
import { createUser } from '../src/services/auth';

let video: string;
beforeAll(() => {
  video = makeVideo(path.join(tempDir(), 'clip.mp4'));
});

let t: Awaited<ReturnType<typeof makeLibrary>>;
beforeEach(async () => {
  t = await makeLibrary();
});

const list = async (query = '') => {
  const res = await request(t.app).get(`/api/movies${query}`).set('Cookie', t.friendCookie).expect(200);
  return res.body as { displayName: string }[];
};

describe('library', () => {
  beforeEach(async () => {
    const make = (displayName: string, releaseYear: number, genre: string) =>
      t.db.movie.create({
        data: {
          displayName,
          releaseYear,
          genre,
          originalFilename: 'x.mp4',
          storagePath: 'Movies/x.mp4',
          duration: 1,
          fileSize: 1n,
          mimeType: 'video/mp4',
          playback: 'direct',
        },
      });
    await make('Interstellar', 2014, 'Sci-fi');
    await make('Amelie', 2001, 'Romance');
    await make('Arrival', 2016, 'Sci-fi');
  });

  it('searches, filters and sorts', async () => {
    expect((await list('?q=inter')).map((m) => m.displayName)).toEqual(['Interstellar']);
    expect((await list('?genre=Sci-fi&sort=title')).map((m) => m.displayName)).toEqual(['Arrival', 'Interstellar']);
    expect((await list('?sort=year')).map((m) => m.displayName)).toEqual(['Arrival', 'Interstellar', 'Amelie']);
    expect((await list('?year=2001')).map((m) => m.displayName)).toEqual(['Amelie']);
  });
});

describe('one film', () => {
  it('can be renamed by either user without touching the original filename', async () => {
    const movie = await uploadFile(t.app, t.ownerCookie, video, 'Old', 'interstellar_2014.mp4');
    const res = await request(t.app)
      .patch(`/api/movies/${movie.id}`)
      .set('Cookie', t.friendCookie)
      .send({ displayName: 'Interstellar (2014)', releaseYear: 2014, description: '', genre: 'Sci-fi' })
      .expect(200);
    expect(res.body).toMatchObject({ displayName: 'Interstellar (2014)', originalFilename: 'interstellar_2014.mp4', releaseYear: 2014, description: null });
  });

  it('accepts a new poster only if it is an image', async () => {
    const movie = await uploadFile(t.app, t.ownerCookie, video);
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    await request(t.app).put(`/api/movies/${movie.id}/poster`).set('Cookie', t.friendCookie).attach('file', png, 'p.png').expect(200);
    await request(t.app).put(`/api/movies/${movie.id}/poster`).set('Cookie', t.friendCookie).attach('file', Buffer.from('nope'), 'p.png').expect(415);
    const res = await request(t.app).get(`/media/posters/${movie.id}`).set('Cookie', t.friendCookie).expect(200);
    expect(res.headers['content-type']).toBe('image/png');
  });

  it('is deleted only by its uploader or the admin', async () => {
    await createUser(t.db, { username: 'third', displayName: 'Third', password: PASSWORD, role: 'member' });
    const third = await loginAs(t.app, 'third');
    const movie = await uploadFile(t.app, t.friendCookie, video);
    await request(t.app).delete(`/api/movies/${movie.id}`).set('Cookie', third).expect(403);
    await request(t.app).delete(`/api/movies/${movie.id}`).set('Cookie', t.ownerCookie).expect(204);
    expect(await t.db.movie.count()).toBe(0);
  });

  it('takes its files with it when deleted', async () => {
    const movie = await uploadFile(t.app, t.friendCookie, video);
    const row = await t.db.movie.findUniqueOrThrow({ where: { id: movie.id } });
    mkdirSync(path.join(t.root, 'Subtitles'), { recursive: true });
    const subtitle = await t.db.subtitle.create({
      data: { movieId: movie.id, displayName: 'E', originalFilename: 'e.srt', storagePath: 'Subtitles/s.vtt', format: 'srt' },
    });
    const srt = path.join(t.root, 'Subtitles', `${subtitle.id}.srt`);
    const vtt = path.join(t.root, 'Subtitles', `${subtitle.id}.vtt`);
    writeFileSync(srt, 'a');
    writeFileSync(vtt, 'b');
    await request(t.app).delete(`/api/movies/${movie.id}`).set('Cookie', t.friendCookie).expect(204);
    for (const file of [path.join(t.root, row.storagePath), path.join(t.root, row.posterPath!), srt, vtt]) {
      expect(existsSync(file)).toBe(false);
    }
  });

  it('never tells the client where files are', async () => {
    const movie = await uploadFile(t.app, t.friendCookie, video);
    const one = await request(t.app).get(`/api/movies/${movie.id}`).set('Cookie', t.friendCookie).expect(200);
    const all = await list();
    for (const body of [movie, one.body, all]) {
      expect(JSON.stringify(body)).not.toMatch(/wt-store|Movies\/|storagePath|posterPath/);
    }
  });
});
