import { readdirSync } from 'node:fs';
import iconv from 'iconv-lite';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { decodeSubtitle, srtToVtt } from '../src/services/subtitles';
import { makeLibrary } from './helpers/upload';

const marhaba = [0xe3, 0xd1, 0xcd, 0xc8, 0xc7];

describe('decodeSubtitle', () => {
  it('reads Windows-1256 Arabic when the language says so', () => {
    expect(decodeSubtitle(Buffer.from(marhaba), 'ar')).toBe('مرحبا');
    expect(decodeSubtitle(Buffer.from(marhaba), 'ar-TN')).toBe('مرحبا');
  });

  it('recognises Windows-1256 Arabic with no language given', () => {
    const line = Buffer.from([...marhaba, 0x20]);
    const srt = Buffer.concat([Buffer.from('1\r\n00:00:01,000 --> 00:00:02,000\r\n'), ...Array(20).fill(line)]);
    expect(decodeSubtitle(srt)).toContain('مرحبا');
  });

  it('reads Windows-1252 French', () => {
    expect(decodeSubtitle(Buffer.from([0x46, 0x72, 0x61, 0x6e, 0xe7, 0x61, 0x69, 0x73]), 'fr')).toBe('Français');
    const text = 'Très bien, à bientôt. Ça va être une belle soirée, déjà.\n'.repeat(10);
    expect(decodeSubtitle(iconv.encode(text, 'windows-1252'))).toBe(text);
  });

  it('leaves UTF-8 alone, with or without a byte order mark', () => {
    expect(decodeSubtitle(Buffer.from('é مرحبا'), 'fr')).toBe('é مرحبا');
    expect(decodeSubtitle(Buffer.from('﻿hello'))).toBe('hello');
    expect(decodeSubtitle(Buffer.concat([Buffer.from([0xff, 0xfe]), iconv.encode('salut', 'utf-16le')]))).toBe('salut');
  });
});

describe('srtToVtt', () => {
  it('converts times and drops styling tags', () => {
    expect(srtToVtt('1\r\n00:00:01,500 --> 00:00:03,000\r\n{\\an8}<font color="red">Hi</font>\r\n')).toBe(
      'WEBVTT\n\n1\n00:00:01.500 --> 00:00:03.000\nHi\n',
    );
  });

  it('keeps italics and does not lose text after a bare <', () => {
    expect(srtToVtt('00:00:01,000 --> 00:00:02,000\n<i>a < b</i>\n\n\n00:00:03,000 --> 00:00:04,000\nc & d')).toBe(
      'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n<i>a &lt; b</i>\n\n00:00:03.000 --> 00:00:04.000\nc &amp; d\n',
    );
  });
});

const srt = Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nHello\n');
const ass = Buffer.from('[Script Info]\nTitle: x\n\n[Events]\nFormat: Start, End, Text\nDialogue: 0:00:01.00,0:00:02.00,Hi\n');

let t: Awaited<ReturnType<typeof makeLibrary>>;
let film: string;
let other: string;
beforeEach(async () => {
  t = await makeLibrary();
  const make = async (displayName: string) =>
    (
      await t.db.movie.create({
        data: {
          displayName,
          originalFilename: 'x.mp4',
          storagePath: 'Movies/x.mp4',
          duration: 100,
          fileSize: 1n,
          mimeType: 'video/mp4',
          playback: 'direct',
        },
      })
    ).id;
  film = await make('A');
  other = await make('B');
});

const add = (movie: string, data: Buffer, filename: string, displayName: string, language = '') =>
  request(t.app)
    .post(`/api/movies/${movie}/subtitles`)
    .set('Cookie', t.friendCookie)
    .field('displayName', displayName)
    .field('language', language)
    .attach('file', data, filename);

const prefs = (cookie: string, movie: string) => ({
  get: async () => (await request(t.app).get(`/api/me/movies/${movie}`).set('Cookie', cookie).expect(200)).body,
  put: (body: object) => request(t.app).put(`/api/me/movies/${movie}`).set('Cookie', cookie).send(body),
});

describe('subtitle files', () => {
  it('stores several per film under custom names and serves them as VTT', async () => {
    const english = await add(film, srt, 'interstellar.2014.eng.srt', 'English', 'en').expect(201);
    await add(film, ass, 'fr.ass', 'Français', 'fr').expect(201);
    expect(english.body).toMatchObject({ displayName: 'English', language: 'en', format: 'vtt', originalFilename: 'interstellar.2014.eng.srt' });
    const list = await request(t.app).get(`/api/movies/${film}/subtitles`).set('Cookie', t.ownerCookie).expect(200);
    expect(list.body.map((s: { displayName: string; format: string }) => [s.displayName, s.format])).toEqual([
      ['English', 'vtt'],
      ['Français', 'ass'],
    ]);
    const served = await request(t.app).get(`/media/subtitles/${english.body.id}`).set('Cookie', t.ownerCookie).expect(200);
    expect(served.headers['content-type']).toBe('text/vtt; charset=utf-8');
    expect(served.text).toMatch(/^WEBVTT/);
    expect(readdirSync(`${t.root}/Subtitles`).filter((f) => f.startsWith(english.body.id)).sort()).toEqual([
      `${english.body.id}.srt`,
      `${english.body.id}.vtt`,
    ]);
    expect(JSON.stringify(list.body)).not.toMatch(/Subtitles\/|wt-store/);
  });

  it('keeps an Arabic filename and name readable', async () => {
    const res = await add(film, srt, 'ترجمة.srt', 'العربية', 'ar').expect(201);
    expect(res.body).toMatchObject({ displayName: 'العربية', originalFilename: 'ترجمة.srt' });
  });

  it('rejects files that are not subtitles', async () => {
    await add(film, Buffer.from('just some text'), 'x.srt', 'X').expect(415);
    await add(film, Buffer.from('MZ\0\0binary'), 'x.exe', 'X').expect(415);
    await add(film, Buffer.from('hello'), 'x.vtt', 'X').expect(415);
    await add(film, srt, 'x.srt', '').expect(400);
    await add(film, Buffer.alloc(6 * 1024 * 1024), 'x.srt', 'Big').expect(413);
    expect(await t.db.subtitle.count()).toBe(0);
  });

  it('can be renamed by anyone but deleted only by the uploader or admin', async () => {
    const sub = (await add(film, srt, 'a.srt', 'Old')).body;
    const res = await request(t.app).patch(`/api/subtitles/${sub.id}`).set('Cookie', t.ownerCookie).send({ displayName: 'New' }).expect(200);
    expect(res.body.displayName).toBe('New');
    await request(t.app).delete(`/api/subtitles/${sub.id}`).set('Cookie', t.ownerCookie).expect(204);
    expect(readdirSync(`${t.root}/Subtitles`)).toEqual([]);
  });

  it('needs a session to read', async () => {
    const sub = (await add(film, srt, 'a.srt', 'A')).body;
    await request(t.app).get(`/media/subtitles/${sub.id}`).expect(401);
    await request(t.app).get(`/api/movies/${film}/subtitles`).expect(401);
  });
});

describe('personal preferences', () => {
  it('lets two people keep different subtitles for the same film', async () => {
    const english = (await add(film, srt, 'e.srt', 'English')).body;
    const french = (await add(film, srt, 'f.srt', 'Français')).body;
    await prefs(t.ownerCookie, film).put({ selectedSubtitleId: english.id }).expect(200);
    await prefs(t.friendCookie, film).put({ selectedSubtitleId: french.id }).expect(200);
    expect((await prefs(t.ownerCookie, film).get()).selectedSubtitleId).toBe(english.id);
    expect((await prefs(t.friendCookie, film).get()).selectedSubtitleId).toBe(french.id);
  });

  it('refuses another film’s subtitle', async () => {
    const sub = (await add(other, srt, 'e.srt', 'English')).body;
    await prefs(t.ownerCookie, film).put({ selectedSubtitleId: sub.id }).expect(400);
  });

  it('forgets the selection when the subtitle is deleted, keeping the rest', async () => {
    const sub = (await add(film, srt, 'e.srt', 'English')).body;
    const mine = prefs(t.ownerCookie, film);
    await mine.put({ selectedSubtitleId: sub.id, lastPosition: 42 }).expect(200);
    await request(t.app).delete(`/api/subtitles/${sub.id}`).set('Cookie', t.ownerCookie).expect(204);
    expect(await mine.get()).toMatchObject({ selectedSubtitleId: null, lastPosition: 42 });
  });

  it('starts empty and remembers style and position separately', async () => {
    const mine = prefs(t.ownerCookie, film);
    expect(await mine.get()).toEqual({ selectedSubtitleId: null, subtitleSettings: null, lastPosition: 0 });
    await mine.put({ subtitleSettings: { size: 'large', color: '#ffff00', background: 'none' } }).expect(200);
    await mine.put({ lastPosition: 10 }).expect(200);
    expect(await mine.get()).toMatchObject({ subtitleSettings: { size: 'large' }, lastPosition: 10 });
    expect(await prefs(t.friendCookie, film).get()).toMatchObject({ subtitleSettings: null, lastPosition: 0 });
  });

  it('keeps player settings per person', async () => {
    const mine = () => request(t.app).get('/api/me/settings').set('Cookie', t.ownerCookie);
    expect((await mine()).body).toEqual({ volume: 1, muted: false, playbackRate: 1, subtitleSize: 'medium', subtitleColor: '#ffffff', subtitleBackground: 'semi' });
    await request(t.app).put('/api/me/settings').set('Cookie', t.ownerCookie).send({ volume: 0.3 }).expect(200);
    await request(t.app).put('/api/me/settings').set('Cookie', t.ownerCookie).send({ volume: 5 }).expect(400);
    expect((await mine()).body.volume).toBe(0.3);
    expect((await request(t.app).get('/api/me/settings').set('Cookie', t.friendCookie)).body.volume).toBe(1);
  });
});
