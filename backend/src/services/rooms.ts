import type { Server as HttpServer } from 'node:http';
import type { Socket } from 'socket.io';
import { positionAt, type RoomEvent, type RoomState } from '@wt/shared';
import type { Db } from '../db';
import { isPlayable } from './movies';
import { attachSockets } from '../sockets';
import { createRuntime, reduce, type RoomAction, type Runtime } from '../sockets/roomState';

const SAVE_EVERY_TICKS = 10;
const RECHECK_EVERY_TICKS = 30;

export interface LiveRoom {
  state: Runtime;
  /** The one socket each user is watching through. */
  sockets: Map<string, Socket>;
  saving: Promise<unknown>;
}

export const publicState = ({ duration: _duration, hostLeftAt: _hostLeftAt, ...state }: Runtime): RoomState => state;

/** The rooms that are currently in memory, and everything that changes them. */
export function roomHub(db: Db) {
  const rooms = new Map<string, Promise<LiveRoom | null>>();
  const loaded = new Map<string, LiveRoom>();
  let io: ReturnType<typeof attachSockets> | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let disposed = false;
  let ticks = 0;

  async function read(roomId: string): Promise<LiveRoom | null> {
    const row = await db.room.findUnique({ where: { id: roomId }, include: { movie: true } });
    if (!row) return null;
    const movie = row.movie && isPlayable(row.movie) ? row.movie : null;
    const state = createRuntime(
      {
        roomId,
        hostId: row.hostId,
        movieId: movie?.id ?? null,
        movieVersion: movie?.fileVersion ?? 0,
        duration: movie?.duration ?? 0,
        position: Math.min(row.playbackPosition, movie?.duration ?? 0),
        seq: row.seq,
      },
      Date.now(),
    );
    const room: LiveRoom = { state, sockets: new Map(), saving: Promise.resolve() };
    loaded.set(roomId, room);
    return room;
  }

  function load(roomId: string): Promise<LiveRoom | null> {
    let room = rooms.get(roomId);
    if (!room) {
      room = read(roomId);
      rooms.set(roomId, room);
      // A failed or missing room is looked up again next time.
      void room.then(
        (value) => value ?? rooms.delete(roomId),
        () => rooms.delete(roomId),
      );
    }
    return room;
  }

  function save(room: LiveRoom) {
    room.saving = room.saving
      .then(() => {
        const s = room.state;
        const now = Date.now();
        // updateMany: the room may have been deleted in the meantime.
        return db.room.updateMany({
          where: { id: s.roomId },
          data: {
            movieId: s.movieId,
            playbackPosition: Math.min(positionAt(s, now), s.duration),
            isPlaying: s.intent === 'play',
            seq: s.seq,
            lastUpdatedAt: new Date(now),
          },
        });
      })
      .catch((error) => console.error('Could not save the room', error));
  }

  function dispatch(room: LiveRoom, action: RoomAction, by: string | null) {
    const now = Date.now();
    const result = reduce(room.state, action, now);
    room.state = result.state;
    if (!result.event) return;
    const event: RoomEvent = { type: result.event, state: publicState(room.state), serverTime: now, by };
    io?.to(room.state.roomId).emit('room:event', event);
    save(room);
  }

  /** Lets go of a socket without telling it anything. */
  function forget(socket: Socket) {
    const roomId = socket.data.roomId as string | undefined;
    if (roomId) void socket.leave(roomId);
    socket.data.roomId = undefined;
  }

  function join(room: LiveRoom, socket: Socket) {
    const userId = socket.data.userId as string;
    const previous = room.sockets.get(userId);
    if (previous && previous !== socket) {
      // Opened in a second tab or device: the newest one takes over.
      previous.emit('room:replaced');
      forget(previous);
    }
    room.sockets.set(userId, socket);
    socket.data.roomId = room.state.roomId;
    void socket.join(room.state.roomId);
    dispatch(room, { type: 'join', userId, displayName: socket.data.displayName as string }, userId);
  }

  function leave(socket: Socket) {
    if (disposed) return;
    const room = loaded.get(socket.data.roomId as string);
    const userId = socket.data.userId as string;
    if (!room || room.sockets.get(userId) !== socket) return;
    room.sockets.delete(userId);
    forget(socket);
    dispatch(room, { type: 'leave', userId }, userId);
  }

  function tick() {
    ticks += 1;
    for (const room of loaded.values()) {
      if (room.sockets.size === 0) continue;
      dispatch(room, { type: 'tick' }, null);
      if (ticks % SAVE_EVERY_TICKS === 0 && room.state.phase === 'playing') save(room);
    }
  }

  return {
    load,
    join,
    leave,
    dispatch,
    /** The room this socket is currently watching in, if any. */
    roomOf: (socket: Socket) => loaded.get(socket.data.roomId as string),

    attach(server: HttpServer) {
      io = attachSockets(server, db, this);
      timer = setInterval(() => {
        tick();
        if (ticks % RECHECK_EVERY_TICKS === 0) void this.recheck();
      }, 1000);
      timer.unref();
    },

    /** Someone removed, or signed out elsewhere, loses the connection too. */
    async recheck() {
      await io?.recheck();
    },

    /** Display names of who is connected to a room. */
    viewers(roomId: string): string[] {
      return loaded.get(roomId)?.state.members.filter((m) => m.connected).map((m) => m.displayName) ?? [];
    },

    activeRoomIds(): string[] {
      return [...loaded].filter(([, room]) => room.sockets.size > 0).map(([id]) => id);
    },

    /** The file served for a film changed: rooms showing it reload, or let go of a film that no longer plays. */
    fileChanged(movie: { id: string; fileVersion: number; playback: string; previousPlayback: string | null }) {
      for (const room of loaded.values()) {
        if (room.state.movieId !== movie.id) continue;
        const action = isPlayable(movie) ? { type: 'reload' as const, movieVersion: movie.fileVersion } : { type: 'unload' as const };
        dispatch(room, action, null);
      }
    },

    movieDeleted(movieId: string) {
      for (const room of loaded.values()) {
        if (room.state.movieId === movieId) dispatch(room, { type: 'unload' }, null);
      }
    },

    close(roomId: string) {
      const room = loaded.get(roomId);
      io?.to(roomId).emit('room:closed');
      for (const socket of room?.sockets.values() ?? []) forget(socket);
      loaded.delete(roomId);
      rooms.delete(roomId);
    },

    async dispose() {
      clearInterval(timer);
      disposed = true;
      for (const room of loaded.values()) save(room);
      await Promise.all([...loaded.values()].map((room) => room.saving));
      await io?.close();
    },
  };
}

export type RoomHub = ReturnType<typeof roomHub>;
