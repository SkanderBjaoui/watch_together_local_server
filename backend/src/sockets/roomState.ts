import { HOST_GRACE_MS, positionAt, START_LEAD_MS, type RoomEventType, type RoomState } from '@wt/shared';

/**
 * The rules of a watch room, with no network or clock of their own.
 * The server holds the truth; players ask, and follow whatever comes back.
 */

export interface Runtime extends RoomState {
  duration: number;
  hostLeftAt: number | null;
}

export type RoomAction =
  | { type: 'join'; userId: string; displayName: string }
  | { type: 'leave'; userId: string }
  | { type: 'play'; userId: string }
  | { type: 'pause'; userId: string; position: number }
  | { type: 'seek'; userId: string; position: number }
  | { type: 'movie'; userId: string; movieId: string | null; duration: number; movieVersion?: number }
  | { type: 'reload'; movieVersion: number }
  | { type: 'status'; userId: string; loadId: number; ready: boolean; position: number }
  | { type: 'unload' }
  | { type: 'tick' };

export interface Result {
  state: Runtime;
  event: RoomEventType | null;
  error?: 'forbidden';
}

/** How far the others may be rewound so a stalled viewer misses nothing. */
const MAX_REWIND_S = 3;

export function createRuntime(
  room: {
    roomId: string;
    hostId: string;
    movieId: string | null;
    movieVersion?: number;
    duration: number;
    position: number;
    seq: number;
  },
  now: number,
): Runtime {
  return {
    ...room,
    movieVersion: room.movieVersion ?? 0,
    intent: 'pause',
    phase: 'paused',
    anchorServerTime: now,
    loadId: 1,
    members: [],
    controllers: [room.hostId],
    hostLeftAt: now,
  };
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
const connected = (s: Runtime) => s.members.filter((m) => m.connected);
const currentPosition = (s: Runtime, now: number) => clamp(positionAt(s, now), 0, s.duration);

function controllersAt(s: Runtime, now: number): string[] {
  const present = connected(s).map((m) => m.userId);
  if (present.includes(s.hostId)) return [s.hostId];
  const graceOver = s.hostLeftAt !== null && now - s.hostLeftAt >= HOST_GRACE_MS;
  return graceOver ? [s.hostId, ...present] : [s.hostId];
}

/** Stops everyone at `position` until each of them says they can play from there. */
function barrier(s: Runtime, now: number, position: number): Runtime {
  return {
    ...s,
    loadId: s.loadId + 1,
    position,
    anchorServerTime: now,
    phase: s.intent === 'play' ? 'waiting' : 'paused',
    members: s.members.map((m) => ({ ...m, ready: false })),
  };
}

const allReady = (s: Runtime) => connected(s).length > 0 && connected(s).every((m) => m.ready);

const startPlaying = (s: Runtime, now: number): Runtime => ({ ...s, phase: 'playing', anchorServerTime: now + START_LEAD_MS });

export function reduce(state: Runtime, action: RoomAction, now: number): Result {
  const unchanged: Result = { state, event: null };
  const forbidden: Result = { state, event: null, error: 'forbidden' };
  const done = (next: Runtime, event: RoomEventType): Result => ({
    state: { ...next, seq: state.seq + 1, controllers: controllersAt(next, now) },
    event,
  });

  if (action.type === 'tick') {
    if (state.phase === 'playing' && positionAt(state, now) >= state.duration) {
      return done({ ...state, intent: 'pause', phase: 'paused', position: state.duration, anchorServerTime: now }, 'pause');
    }
    const changed = controllersAt(state, now).join() !== state.controllers.join();
    return changed ? done(state, 'host') : unchanged;
  }

  // The film was deleted while the room was open.
  if (action.type === 'unload') {
    return done(barrier({ ...state, movieId: null, movieVersion: 0, duration: 0, intent: 'pause' }, now, 0), 'movie');
  }

  // The film's file was replaced: everyone loads the new one from the same spot.
  if (action.type === 'reload') {
    return done(barrier({ ...state, movieVersion: action.movieVersion }, now, currentPosition(state, now)), 'movie');
  }

  if (action.type === 'join') {
    const member = { userId: action.userId, displayName: action.displayName, connected: true, ready: false };
    const known = state.members.some((m) => m.userId === action.userId);
    const next: Runtime = {
      ...state,
      hostLeftAt: action.userId === state.hostId ? null : state.hostLeftAt,
      members: known ? state.members.map((m) => (m.userId === action.userId ? member : m)) : [...state.members, member],
    };
    // Everyone waits while the newcomer loads.
    return done(barrier(next, now, currentPosition(state, now)), 'join');
  }

  const actor = state.members.find((m) => m.userId === action.userId && m.connected);
  if (!actor) return forbidden;

  switch (action.type) {
    case 'leave': {
      const next: Runtime = {
        ...state,
        hostLeftAt: action.userId === state.hostId ? now : state.hostLeftAt,
        members: state.members.map((m) => (m.userId === action.userId ? { ...m, connected: false, ready: false } : m)),
      };
      if (connected(next).length === 0) {
        return done(
          { ...next, intent: 'pause', phase: 'paused', position: currentPosition(state, now), anchorServerTime: now },
          'leave',
        );
      }
      return done(next.phase === 'waiting' && allReady(next) ? startPlaying(next, now) : next, 'leave');
    }

    case 'play': {
      if (state.intent === 'play' || state.movieId === null) return unchanged;
      const next: Runtime = { ...state, intent: 'play' };
      if (state.duration > 0 && state.position >= state.duration - 0.5) return done(barrier(next, now, 0), 'play');
      return done(allReady(next) ? startPlaying(next, now) : { ...next, phase: 'waiting' }, 'play');
    }

    case 'pause': {
      if (state.intent === 'pause') return unchanged;
      // Settle on what the person pressing pause saw, but never far from the server's own clock.
      const computed = currentPosition(state, now);
      const position = clamp(clamp(action.position, computed - 1, computed + 1), 0, state.duration);
      return done({ ...state, intent: 'pause', phase: 'paused', position, anchorServerTime: now }, 'pause');
    }

    case 'seek':
    case 'movie': {
      if (!controllersAt(state, now).includes(action.userId)) return forbidden;
      if (action.type === 'seek') {
        return done(barrier(state, now, clamp(action.position, 0, state.duration)), 'seek');
      }
      const movieVersion = action.movieVersion ?? 0;
      return done(barrier({ ...state, movieId: action.movieId, movieVersion, duration: action.duration }, now, 0), 'movie');
    }

    case 'status': {
      if (action.loadId !== state.loadId) return unchanged;
      if (state.phase === 'playing' && !action.ready) {
        const computed = currentPosition(state, now);
        const position = Math.max(0, Math.min(computed, Math.max(action.position, computed - MAX_REWIND_S)));
        return done(barrier(state, now, position), 'wait');
      }
      if (actor.ready === action.ready) return unchanged;
      const next: Runtime = {
        ...state,
        members: state.members.map((m) => (m.userId === action.userId ? { ...m, ready: action.ready } : m)),
      };
      if (next.phase === 'waiting' && allReady(next)) return done(startPlaying(next, now), 'resume');
      return done(next, 'wait');
    }
  }
}
