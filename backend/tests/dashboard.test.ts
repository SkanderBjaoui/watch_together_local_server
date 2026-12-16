import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { io } from 'socket.io-client';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DashboardDto } from '@wt/shared';
import type { roomHub } from '../src/services/rooms';
import { makeLibrary } from './helpers/upload';

let t: Awaited<ReturnType<typeof makeLibrary>>;
beforeEach(async () => {
  t = await makeLibrary();
});

const film = (name: string) =>
  t.db.movie.create({
    data: {
      displayName: name,
      originalFilename: 'f.mp4',
      storagePath: `Movies/${name}.mp4`,
      duration: 1000,
      fileSize: 1n,
      mimeType: 'video/mp4',
      playback: 'direct',
    },
  });

const dashboard = async (cookie = t.ownerCookie) =>
  (await request(t.app).get('/api/dashboard').set('Cookie', cookie).expect(200)).body as DashboardDto;

const watched = (userId: string, movieId: string, lastPosition: number) =>
  t.db.userMoviePreference.create({ data: { userId, movieId, lastPosition } });

describe('dashboard', () => {
  it('continue watching lists only my films between 1% and 95%', async () => {
    const [barely, half, finished, theirs] = [await film('barely'), await film('half'), await film('finished'), await film('theirs')];
    await watched(t.owner.id, barely.id, 5);
    await watched(t.owner.id, half.id, 500);
    await watched(t.owner.id, finished.id, 980);
    await watched(t.friend.id, theirs.id, 500);
    const body = await dashboard();
    expect(body.continueWatching.map((c) => [c.movie.displayName, c.position])).toEqual([['half', 500]]);
    expect(body.recentlyWatched.map((m) => m.displayName).sort()).toEqual(['barely', 'finished', 'half']);
    expect(body.recentlyAdded).toHaveLength(4);
    expect(body.activeRoom).toBeNull();
  });

  it('active room is one with a connected member', async () => {
    const movie = await film('one');
    const create = async (name: string) =>
      (await request(t.app).post('/api/rooms').set('Cookie', t.ownerCookie).send({ name, movieId: movie.id }).expect(201)).body;
    const live = await create('Live');
    await create('Quiet');
    expect((await dashboard()).activeRoom).toBeNull();
    expect((await dashboard()).recentRooms).toHaveLength(2);

    const hub = t.app.locals.rooms as ReturnType<typeof roomHub>;
    const server: Server = t.app.listen(0);
    hub.attach(server);
    const socket = io(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, {
      extraHeaders: { cookie: t.ownerCookie },
      transports: ['websocket'],
    });
    try {
      await socket.emitWithAck('room:join', { code: live.inviteCode });
      const body = await dashboard(t.friendCookie);
      expect(body.activeRoom).toMatchObject({ name: 'Live', viewers: ['Owner'] });
    } finally {
      socket.close();
      await hub.dispose();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
