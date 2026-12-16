import { describe, expect, it } from 'vitest';
import { createRuntime, reduce, type RoomAction, type Runtime } from '../src/sockets/roomState';

const HOST = 'h';
const GUEST = 'g';
const start = 1_000_000;

/** Drives the reducer and remembers the clock. */
function room() {
  let now = start;
  let state: Runtime = createRuntime({ roomId: 'r', hostId: HOST, movieId: 'm', duration: 100, position: 0, seq: 0 }, now);
  const api = {
    get state() {
      return state;
    },
    get now() {
      return now;
    },
    wait(ms: number) {
      now += ms;
      return api;
    },
    send(action: RoomAction) {
      const result = reduce(state, action, now);
      state = result.state;
      return result;
    },
    join: (userId: string) => api.send({ type: 'join', userId, displayName: userId }),
    ready: (userId: string, position = state.position) =>
      api.send({ type: 'status', userId, loadId: state.loadId, ready: true, position }),
    stall: (userId: string, position: number) =>
      api.send({ type: 'status', userId, loadId: state.loadId, ready: false, position }),
    /** Both joined, ready and playing. */
    playing() {
      api.join(HOST);
      api.join(GUEST);
      api.ready(HOST);
      api.ready(GUEST);
      api.send({ type: 'play', userId: HOST });
      return api;
    },
  };
  return api;
}

describe('play and pause', () => {
  it('both members can play and pause', () => {
    const r = room().playing();
    r.wait(5000);
    expect(r.send({ type: 'pause', userId: GUEST, position: 4.6 }).event).toBe('pause');
    expect(r.state).toMatchObject({ phase: 'paused', intent: 'pause', position: 4.6 });
    expect(r.send({ type: 'play', userId: GUEST }).event).toBe('play');
    expect(r.state.phase).toBe('playing');
  });

  it('play waits until everyone is ready then anchors in the future', () => {
    const r = room();
    r.join(HOST);
    r.join(GUEST);
    r.send({ type: 'play', userId: GUEST });
    expect(r.state.phase).toBe('waiting');
    r.ready(HOST);
    expect(r.state.phase).toBe('waiting');
    expect(r.ready(GUEST).event).toBe('resume');
    expect(r.state).toMatchObject({ phase: 'playing', anchorServerTime: r.now + 400 });
  });

  it('keeps a pause position close to the server’s own', () => {
    const r = room().playing();
    r.wait(10_400);
    r.send({ type: 'pause', userId: GUEST, position: 50 });
    expect(r.state.position).toBeCloseTo(11, 5);
  });

  it('strangers cannot touch the room', () => {
    const r = room().playing();
    expect(r.send({ type: 'pause', userId: 'x', position: 0 })).toMatchObject({ error: 'forbidden', event: null });
  });
});

describe('seeking and changing the film', () => {
  it('guest seek is forbidden while host connected', () => {
    const r = room().playing();
    expect(r.send({ type: 'seek', userId: GUEST, position: 30 }).error).toBe('forbidden');
    expect(r.send({ type: 'movie', userId: GUEST, movieId: 'n', duration: 9 }).error).toBe('forbidden');
  });

  it('a host seek makes both reload, then restarts together', () => {
    const r = room().playing();
    r.send({ type: 'seek', userId: HOST, position: 30 });
    expect(r.state).toMatchObject({ phase: 'waiting', position: 30 });
    r.ready(HOST);
    r.ready(GUEST);
    expect(r.state.phase).toBe('playing');
  });

  it('a seek while paused stays paused', () => {
    const r = room();
    r.join(HOST);
    r.send({ type: 'seek', userId: HOST, position: 250 });
    expect(r.state).toMatchObject({ phase: 'paused', position: 100 });
  });

  it('guest may seek 30s after host leaves and loses it when host returns', () => {
    const r = room().playing();
    r.send({ type: 'leave', userId: HOST });
    expect(r.wait(29_000).send({ type: 'tick' }).event).toBeNull();
    expect(r.send({ type: 'seek', userId: GUEST, position: 5 }).error).toBe('forbidden');
    expect(r.wait(1000).send({ type: 'tick' }).event).toBe('host');
    expect(r.state.controllers).toContain(GUEST);
    expect(r.send({ type: 'seek', userId: GUEST, position: 5 }).event).toBe('seek');
    r.join(HOST);
    expect(r.state.controllers).toEqual([HOST]);
  });

  it('changing film resets to the start', () => {
    const r = room().playing();
    r.wait(3000).send({ type: 'movie', userId: HOST, movieId: 'n', duration: 200 });
    expect(r.state).toMatchObject({ movieId: 'n', duration: 200, position: 0, phase: 'waiting' });
  });
});

describe('buffering', () => {
  it('a stall stops both and keeps waiting with no time limit', () => {
    const r = room().playing();
    r.wait(10_400);
    expect(r.stall(GUEST, 10).event).toBe('wait');
    expect(r.state.phase).toBe('waiting');
    r.ready(HOST);
    r.wait(10 * 60_000).send({ type: 'tick' });
    expect(r.state.phase).toBe('waiting');
    r.ready(GUEST);
    expect(r.state.phase).toBe('playing');
  });

  it('stall rewinds to the stalled viewer, at most 3s', () => {
    const near = room().playing();
    near.wait(20_400).stall(GUEST, 19);
    expect(near.state.position).toBeCloseTo(19, 5);
    const far = room().playing();
    far.wait(20_400).stall(GUEST, 2);
    expect(far.state.position).toBeCloseTo(17, 5);
  });

  it('disconnect of the stalled viewer resumes the other', () => {
    const r = room().playing();
    r.wait(5000).stall(GUEST, 4);
    r.ready(HOST);
    r.send({ type: 'leave', userId: GUEST });
    expect(r.state.phase).toBe('playing');
  });

  it('disconnect during playback leaves the other playing', () => {
    const r = room().playing();
    const anchor = r.state.anchorServerTime;
    r.wait(5000).send({ type: 'leave', userId: GUEST });
    expect(r.state).toMatchObject({ phase: 'playing', anchorServerTime: anchor });
  });

  it('pause during a wait stays paused after ready', () => {
    const r = room().playing();
    r.wait(5000).stall(GUEST, 4);
    r.send({ type: 'pause', userId: HOST, position: 4 });
    r.ready(HOST);
    r.ready(GUEST);
    expect(r.state.phase).toBe('paused');
  });

  it('join mid-playback waits', () => {
    const r = room();
    r.join(HOST);
    r.ready(HOST);
    r.send({ type: 'play', userId: HOST });
    r.wait(8400).join(GUEST);
    expect(r.state.phase).toBe('waiting');
    expect(r.state.position).toBeCloseTo(8, 5);
  });

  it('stale loadId ignored', () => {
    const r = room().playing();
    const old = r.state.loadId;
    r.send({ type: 'seek', userId: HOST, position: 30 });
    expect(r.send({ type: 'status', userId: GUEST, loadId: old, ready: true, position: 0 }).event).toBeNull();
    expect(r.state.members.find((m) => m.userId === GUEST)!.ready).toBe(false);
  });
});

describe('bookkeeping', () => {
  it('seq strictly increases with every event', () => {
    const r = room();
    const seen = [r.state.seq];
    const note = (result: { event: unknown; state: Runtime }) => result.event && seen.push(result.state.seq);
    note(r.join(HOST));
    note(r.join(GUEST));
    note(r.send({ type: 'play', userId: HOST }));
    note(r.ready(HOST));
    note(r.ready(GUEST));
    note(r.send({ type: 'pause', userId: GUEST, position: 0 }));
    expect(seen).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('repeating a command changes nothing', () => {
    const r = room().playing();
    expect(r.send({ type: 'play', userId: GUEST }).event).toBeNull();
  });

  it('end of film pauses; play restarts', () => {
    const r = room().playing();
    r.wait(101_000).send({ type: 'tick' });
    expect(r.state).toMatchObject({ phase: 'paused', intent: 'pause', position: 100 });
    r.send({ type: 'play', userId: GUEST });
    expect(r.state).toMatchObject({ phase: 'waiting', position: 0 });
  });

  it('pauses when the last viewer leaves', () => {
    const r = room().playing();
    r.wait(6400).send({ type: 'leave', userId: GUEST });
    r.send({ type: 'leave', userId: HOST });
    expect(r.state).toMatchObject({ phase: 'paused', intent: 'pause' });
    expect(r.state.position).toBeCloseTo(6, 5);
  });
});

describe('when the film’s file changes', () => {
  it('stops both on the same spot and reloads, then carries on', () => {
    const r = room().playing();
    r.wait(10_400);
    expect(r.send({ type: 'reload', movieVersion: 2 }).event).toBe('movie');
    expect(r.state).toMatchObject({ movieId: 'm', movieVersion: 2, phase: 'waiting', intent: 'play' });
    expect(r.state.position).toBeCloseTo(10, 5);
  });
});

describe('a room without a film', () => {
  it('empties and stops when its film is deleted', () => {
    const r = room().playing();
    expect(r.send({ type: 'unload' }).event).toBe('movie');
    expect(r.state).toMatchObject({ movieId: null, duration: 0, position: 0, intent: 'pause', phase: 'paused' });
  });

  it('cannot be played', () => {
    const r = room().playing();
    r.send({ type: 'unload' });
    expect(r.send({ type: 'play', userId: GUEST }).event).toBeNull();
  });
});
