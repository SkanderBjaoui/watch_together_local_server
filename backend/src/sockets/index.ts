import { randomUUID } from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import type { ChatMessage } from '@wt/shared';
import { Server, type Socket } from 'socket.io';
import { z } from 'zod';
import type { Db } from '../db';
import { sameOrigin } from '../middleware/origin';
import { getSessionUser } from '../services/auth';
import { isPlayable } from '../services/movies';
import { publicState, type LiveRoom, type RoomHub } from '../services/rooms';

const position = z.number().finite().min(0);
const schemas = {
  // `client` names one open page; `takeover` is false when it is only reconnecting by itself.
  join: z.object({ code: z.string().min(1).max(100), client: z.string().max(100).optional(), takeover: z.boolean().default(true) }),
  position: z.object({ position }),
  chat: z.object({ text: z.string().trim().min(1).max(500) }),
  movie: z.object({ movieId: z.string().min(1).max(100).nullable() }),
  status: z.object({ loadId: z.number().int(), ready: z.boolean(), position }),
};

type Ack = (reply: unknown) => void;
const answer = (ack: unknown, reply: unknown) => {
  if (typeof ack === 'function') (ack as Ack)(reply);
};

export function attachSockets(server: HttpServer, db: Db, hub: RoomHub) {
  const io = new Server(server, {
    serveClient: false,
    // Other upgrade requests belong to Next's live reload.
    destroyUpgrade: false,
    pingInterval: 5000,
    pingTimeout: 10_000,
    maxHttpBufferSize: 10_000,
    allowRequest: (req, done) => done(null, sameOrigin(req.headers)),
  });

  io.use(async (socket, next) => {
    const cookie = socket.request.headers.cookie;
    const user = await getSessionUser(db, cookie).catch(() => null);
    if (!user) return next(new Error('Please sign in'));
    socket.data = { userId: user.id, displayName: user.displayName, cookie };
    next();
  });

  io.on('connection', (socket: Socket) => {
    const userId = socket.data.userId as string;
    socket.on('clock:ping', (_payload, ack) => answer(ack, { serverTime: Date.now() }));

    /** Runs a command for the room this socket is in, ignoring anything malformed. */
    const on = <T>(name: string, schema: z.ZodType<T>, run: (room: LiveRoom, value: T) => unknown) =>
      socket.on(name, async (payload) => {
        const parsed = schema.safeParse(payload ?? {});
        const room = hub.roomOf(socket);
        if (!parsed.success || !room) return;
        try {
          await run(room, parsed.data);
        } catch (error) {
          console.error(`${name} failed`, error);
        }
      });

    socket.on('room:join', async (payload, ack) => {
      const parsed = schemas.join.safeParse(payload);
      if (!parsed.success) return answer(ack, { ok: false, error: 'Unknown room' });
      try {
        const row = await db.room.findUnique({ where: { inviteCode: parsed.data.code } });
        const member =
          row && (await db.roomMember.findUnique({ where: { roomId_userId: { roomId: row.id, userId } } }));
        const room = member ? await hub.load(row.id) : null;
        if (!room) return answer(ack, { ok: false, error: 'Open the invite link to join this room first' });
        if (!socket.connected) return;
        // A device waking up must not snatch the room from the one opened since.
        const other = room.sockets.get(userId);
        if (!parsed.data.takeover && other && other !== socket && other.data.clientId !== parsed.data.client) {
          return answer(ack, { ok: false, replaced: true });
        }
        socket.data.clientId = parsed.data.client;
        if (hub.roomOf(socket) && hub.roomOf(socket) !== room) hub.leave(socket);
        hub.join(room, socket);
        answer(ack, { ok: true, state: publicState(room.state) });
      } catch (error) {
        console.error('room:join failed', error);
        answer(ack, { ok: false, error: 'Something went wrong' });
      }
    });

    on('room:play', z.object({}), (room) => hub.dispatch(room, { type: 'play', userId }, userId));
    on('room:pause', schemas.position, (room, v) => hub.dispatch(room, { type: 'pause', userId, ...v }, userId));
    on('room:seek', schemas.position, (room, v) => hub.dispatch(room, { type: 'seek', userId, ...v }, userId));
    on('room:status', schemas.status, (room, v) => hub.dispatch(room, { type: 'status', userId, ...v }, userId));
    on('room:movie', schemas.movie, async (room, { movieId }) => {
      const movie = movieId ? await db.movie.findUnique({ where: { id: movieId } }) : null;
      if (movieId && (!movie || !isPlayable(movie))) return;
      // The socket may have been replaced while we were looking the film up.
      if (hub.roomOf(socket) !== room) return;
      const next = { movieId, duration: movie?.duration ?? 0, movieVersion: movie?.fileVersion ?? 0 };
      hub.dispatch(room, { type: 'movie', userId, ...next }, userId);
    });

    // Answered, so that a box is only left empty once the message is really through.
    socket.on('chat:send', (payload, ack) => {
      const parsed = schemas.chat.safeParse(payload);
      const room = hub.roomOf(socket);
      if (!parsed.success || !room) return answer(ack, { ok: false });
      const message: ChatMessage = { id: randomUUID(), userId, displayName: socket.data.displayName as string, text: parsed.data.text };
      io.to(room.state.roomId).emit('chat:message', message);
      answer(ack, { ok: true });
    });
    on('chat:typing', z.object({}), (room) => {
      socket.to(room.state.roomId).emit('chat:typing');
    });

    socket.on('room:leave', () => hub.leave(socket));
    socket.on('disconnect', () => hub.leave(socket));
  });

  return Object.assign(io, {
    /** Drops connections whose session is no longer valid. */
    async recheck() {
      for (const socket of io.sockets.sockets.values()) {
        const user = await getSessionUser(db, socket.data.cookie as string).catch(() => undefined);
        if (user === null) socket.disconnect(true);
      }
    },
  });
}
