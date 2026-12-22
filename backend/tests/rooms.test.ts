import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ChatMessage, RoomEvent, RoomState } from '@wt/shared';
import { createApp } from '../src/app';
import type { roomHub } from '../src/services/rooms';
import { loginAs, PASSWORD } from './helpers/auth';
import { makeLibrary } from './helpers/upload';
import { createUser } from '../src/services/auth';

let t: Awaited<ReturnType<typeof makeLibrary>>;
let movieId: string;
const servers: Server[] = [];
const sockets: Socket[] = [];
const hubs: ReturnType<typeof roomHub>[] = [];

function listen(app: typeof t.app) {
  const server = app.listen(0);
  const hub = app.locals.rooms as ReturnType<typeof roomHub>;
  hub.attach(server);
  servers.push(server);
  hubs.push(hub);
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

let url: string;
beforeEach(async () => {
  t = await makeLibrary();
  movieId = (
    await t.db.movie.create({
      data: {
        displayName: 'Film',
        originalFilename: 'f.mp4',
        storagePath: 'Movies/f.mp4',
        duration: 600,
        fileSize: 1n,
        mimeType: 'video/mp4',
        playback: 'direct',
      },
    })
  ).id;
  url = listen(t.app);
});

afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.close();
  for (const hub of hubs.splice(0)) await hub.dispose();
  for (const server of servers.splice(0)) await new Promise((r) => server.close(r));
});

const createRoom = async (password?: string) =>
  (await request(t.app).post('/api/rooms').set('Cookie', t.ownerCookie).send({ name: 'Friday', movieId, password }).expect(201))
    .body as { id: string; inviteCode: string };

const joinHttp = (code: string, cookie = t.friendCookie, password?: string) =>
  request(t.app).post(`/api/rooms/${code}/join`).set('Cookie', cookie).send({ password });

/** A connected player that remembers every room event. */
async function player(cookie: string, address = url) {
  const socket = io(address, { extraHeaders: { cookie }, transports: ['websocket'], reconnection: false });
  sockets.push(socket);
  const events: RoomEvent[] = [];
  const flags = { replaced: false, closed: false };
  socket.on('room:event', (e: RoomEvent) => events.push(e));
  socket.on('room:replaced', () => (flags.replaced = true));
  socket.on('room:closed', () => (flags.closed = true));
  await new Promise<void>((resolve, reject) => {
    socket.on('connect', resolve);
    socket.on('connect_error', reject);
  });
  const latest = () => events.at(-1)!.state;
  return {
    socket,
    events,
    flags,
    join: (code: string) => socket.emitWithAck('room:join', { code }) as Promise<{ ok: boolean; state?: RoomState; error?: string }>,
    latest,
    until: (test: (state: RoomState) => boolean) => expect.poll(() => events.length > 0 && test(latest()), { timeout: 5000 }).toBe(true),
    ready: () => socket.emit('room:status', { loadId: latest().loadId, ready: true, position: latest().position }),
  };
}

async function twoPlaying() {
  const room = await createRoom();
  await joinHttp(room.inviteCode).expect(200);
  const owner = await player(t.ownerCookie);
  const friend = await player(t.friendCookie);
  await owner.join(room.inviteCode);
  await friend.join(room.inviteCode);
  await owner.until((s) => s.members.filter((m) => m.connected).length === 2);
  await friend.until((s) => s.members.length === 2);
  owner.ready();
  friend.ready();
  friend.socket.emit('room:play');
  await owner.until((s) => s.phase === 'playing');
  await friend.until((s) => s.phase === 'playing');
  return { room, owner, friend };
}

describe('getting in', () => {
  it('refuses a socket without a session', async () => {
    await expect(player('wt_session=nope')).rejects.toThrow();
  });

  it('refuses a socket opened from another site', async () => {
    const socket = io(url, { extraHeaders: { cookie: t.ownerCookie, origin: 'https://evil.example' }, transports: ['websocket'], reconnection: false });
    sockets.push(socket);
    await new Promise<void>((resolve) => socket.on('connect_error', () => resolve()));
  });

  it('needs the password of a password room', async () => {
    const room = await createRoom('secret');
    await joinHttp(room.inviteCode).expect(403);
    await joinHttp(room.inviteCode, t.friendCookie, 'wrong').expect(403);
    await joinHttp(room.inviteCode, t.friendCookie, 'secret').expect(200);
    await joinHttp(room.inviteCode).expect(200);
    const info = await request(t.app).get(`/api/rooms/${room.inviteCode}`).set('Cookie', t.friendCookie).expect(200);
    expect(info.body).toMatchObject({ needsPassword: true, isMember: true, name: 'Friday' });
    expect(JSON.stringify(info.body)).not.toContain('argon2');
  });

  it('refuses a socket join before the room was joined', async () => {
    const room = await createRoom();
    const friend = await player(t.friendCookie);
    expect((await friend.join(room.inviteCode)).ok).toBe(false);
    expect((await friend.join('no-such-code')).ok).toBe(false);
  });

  it('only offers films that can play', async () => {
    await t.db.movie.update({ where: { id: movieId }, data: { playback: 'needs_convert' } });
    await request(t.app).post('/api/rooms').set('Cookie', t.ownerCookie).send({ name: 'x', movieId }).expect(400);
  });
});

describe('watching', () => {
  it('play from the guest reaches both with the same seq', async () => {
    const { owner, friend } = await twoPlaying();
    // The start arrives as 'play' or 'resume' depending on which message got there first.
    const started = (events: RoomEvent[]) => events.find((e) => e.state.phase === 'playing')!;
    expect(started(owner.events).state.seq).toBe(started(friend.events).state.seq);
    expect(started(owner.events).state.roomId).toBeTruthy();
    expect(JSON.stringify(owner.latest())).not.toContain('hostLeftAt');
  });

  it('a stall pauses both and ready resumes both', async () => {
    const { owner, friend } = await twoPlaying();
    friend.socket.emit('room:status', { loadId: friend.latest().loadId, ready: false, position: 0 });
    await owner.until((s) => s.phase === 'waiting');
    await friend.until((s) => s.phase === 'waiting');
    owner.ready();
    friend.ready();
    await owner.until((s) => s.phase === 'playing');
  });

  it('a disconnect leaves the other playing', async () => {
    const { owner, friend } = await twoPlaying();
    friend.socket.close();
    await owner.until((s) => s.members.some((m) => !m.connected));
    expect(owner.latest().phase).toBe('playing');
  });

  it('a second tab of the same user takes over and the room does not wait for the first', async () => {
    const { room, owner, friend } = await twoPlaying();
    const second = await player(t.friendCookie);
    await second.join(room.inviteCode);
    await expect.poll(() => friend.flags.replaced).toBe(true);
    await owner.until((s) => s.phase === 'waiting');
    owner.ready();
    await second.until((s) => s.members.length === 2);
    second.ready();
    await owner.until((s) => s.phase === 'playing');
    const before = owner.events.length;
    friend.socket.emit('room:pause', { position: 0 });
    friend.socket.close();
    await new Promise((r) => setTimeout(r, 200));
    expect(owner.events.length).toBe(before);
    expect(owner.latest().members.every((m) => m.connected)).toBe(true);
  });

  it('ignores nonsense', async () => {
    const { owner } = await twoPlaying();
    owner.socket.emit('room:seek', { position: 'x' });
    owner.socket.emit('room:status', null);
    owner.socket.emit('room:movie', { movieId: 'nope' });
    const before = owner.events.length;
    await new Promise((r) => setTimeout(r, 200));
    expect(owner.events.length).toBe(before);
    expect((await owner.socket.emitWithAck('clock:ping', {})).serverTime).toBeGreaterThan(0);
  });

  it('leaves the room with no film when its film is deleted', async () => {
    const { owner } = await twoPlaying();
    await request(t.app).delete(`/api/movies/${movieId}`).set('Cookie', t.ownerCookie).expect(204);
    await owner.until((s) => s.movieId === null && s.phase === 'paused');
  });

  it('restarts paused at the saved position', async () => {
    const { room, owner } = await twoPlaying();
    await new Promise((r) => setTimeout(r, 1500));
    owner.socket.emit('room:pause', { position: 1 });
    await owner.until((s) => s.phase === 'paused');
    const position = owner.latest().position;
    for (const hub of hubs.splice(0)) await hub.dispose();

    const restarted = listen(createApp({ db: t.db }));
    const again = await player(t.ownerCookie, restarted);
    const reply = await again.join(room.inviteCode);
    expect(reply.state).toMatchObject({ phase: 'paused', intent: 'pause' });
    expect(reply.state!.position).toBeCloseTo(position, 1);
  });
});

describe('during a room', () => {
  it('cuts off someone who has signed out', async () => {
    const { owner, friend } = await twoPlaying();
    await request(t.app).post('/api/auth/logout').set('Cookie', t.friendCookie).expect(204);
    await hubs[0].recheck();
    await expect.poll(() => friend.socket.connected).toBe(false);
    expect(owner.socket.connected).toBe(true);
  });

  it('lets the host change the film for both', async () => {
    const next = await t.db.movie.create({
      data: {
        displayName: 'Second',
        originalFilename: 's.mp4',
        storagePath: 'Movies/s.mp4',
        duration: 90,
        fileSize: 1n,
        mimeType: 'video/mp4',
        playback: 'ready',
      },
    });
    const { owner, friend } = await twoPlaying();
    friend.socket.emit('room:movie', { movieId: next.id });
    owner.socket.emit('room:movie', { movieId: next.id });
    await friend.until((s) => s.movieId === next.id && s.position === 0 && s.phase === 'waiting');
    expect(friend.events.filter((e) => e.type === 'movie')).toHaveLength(1);
  });
});

describe('one screen per person', () => {
  const joinAs = (who: Awaited<ReturnType<typeof player>>, code: string, client: string, takeover: boolean) =>
    who.socket.emitWithAck('room:join', { code, client, takeover }) as Promise<{ ok: boolean; replaced?: boolean }>;

  it('does not let a sleeping device take the room back when it reconnects', async () => {
    const room = await createRoom();
    const laptop = await player(t.ownerCookie);
    await joinAs(laptop, room.inviteCode, 'laptop', true);
    const phone = await player(t.ownerCookie);
    await joinAs(phone, room.inviteCode, 'phone', true);
    const woken = await player(t.ownerCookie);
    expect(await joinAs(woken, room.inviteCode, 'laptop', false)).toMatchObject({ ok: false, replaced: true });
    await new Promise((r) => setTimeout(r, 200));
    expect(phone.flags.replaced).toBe(false);
  });

  it('lets the same device straight back in while its old connection lingers', async () => {
    const room = await createRoom();
    const before = await player(t.ownerCookie);
    await joinAs(before, room.inviteCode, 'phone', true);
    const after = await player(t.ownerCookie);
    expect((await joinAs(after, room.inviteCode, 'phone', false)).ok).toBe(true);
  });
});

describe('closing a room', () => {
  it('is for the host or the admin, and tells the viewers', async () => {
    const { room, friend } = await twoPlaying();
    await createUser(t.db, { username: 'third', displayName: 'T', password: PASSWORD, role: 'member' });
    await request(t.app).delete(`/api/rooms/${room.id}`).set('Cookie', await loginAs(t.app, 'third')).expect(403);
    await request(t.app).delete(`/api/rooms/${room.id}`).set('Cookie', t.ownerCookie).expect(204);
    await expect.poll(() => friend.flags.closed).toBe(true);
    const list = await request(t.app).get('/api/rooms').set('Cookie', t.friendCookie).expect(200);
    expect(list.body).toEqual([]);
  });
});

describe('chat', () => {
  const inbox = (p: Awaited<ReturnType<typeof player>>) => {
    const got = { messages: [] as ChatMessage[], typing: 0 };
    p.socket.on('chat:message', (m: ChatMessage) => got.messages.push(m));
    p.socket.on('chat:typing', () => (got.typing += 1));
    return got;
  };
  /** A round trip, so anything the server was going to send has arrived. */
  const settle = async (...players: Awaited<ReturnType<typeof player>>[]) => {
    await new Promise((resolve) => setTimeout(resolve, 100));
    for (const p of players) await p.socket.emitWithAck('clock:ping', {});
  };

  it('passes a message to both, trimmed and signed by the server', async () => {
    const { owner, friend } = await twoPlaying();
    const [a, b] = [inbox(owner), inbox(friend)];
    friend.socket.emit('chat:send', { text: '  hi  ', userId: 'someone-else' });
    await settle(friend, owner);
    const expected = { id: expect.any(String), userId: t.friend.id, displayName: 'Friend', text: 'hi' };
    expect(a.messages).toEqual([expected]);
    expect(b.messages).toEqual([expected]);
  });

  it('tells the sender the message arrived', async () => {
    const { friend } = await twoPlaying();
    await expect(friend.socket.timeout(2000).emitWithAck('chat:send', { text: 'hi' })).resolves.toEqual({ ok: true });
    await expect(friend.socket.timeout(2000).emitWithAck('chat:send', { text: ' ' })).resolves.toEqual({ ok: false });
  });

  it('drops blank, oversized and malformed messages', async () => {
    const { owner, friend } = await twoPlaying();
    const a = inbox(owner);
    for (const payload of [{ text: '   ' }, { text: 'x'.repeat(501) }, { text: 5 }, null, { text: 'ok' }]) {
      friend.socket.emit('chat:send', payload);
    }
    await settle(friend, owner);
    expect(a.messages.map((m) => m.text)).toEqual(['ok']);
  });

  it('tells only the other person about typing', async () => {
    const { owner, friend } = await twoPlaying();
    const [a, b] = [inbox(owner), inbox(friend)];
    friend.socket.emit('chat:typing', {});
    await settle(friend, owner);
    expect([a.typing, b.typing]).toEqual([1, 0]);
  });

  it('gives nothing to someone who has not joined', async () => {
    const { owner } = await twoPlaying();
    const a = inbox(owner);
    const outsider = await player(t.friendCookie);
    outsider.socket.emit('chat:send', { text: 'let me in' });
    await settle(outsider, owner);
    expect(a.messages).toEqual([]);
  });
});
