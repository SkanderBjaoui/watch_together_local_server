'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { correction, DRIFT_IGNORE_S, positionAt, type RoomState } from '@wt/shared';
import type { PlayerController } from '@/components/player/VideoPlayer';
import type { Room } from './useRoom';

const STALL_MS = 500;
const RECOVER_MS = 1000;
/** A jump this far from the room's clock was made by a person. */
const SCRUB_S = 2;
const SCRUB_SETTLE_MS = 400;

/** On an iPhone, full screen shows the system's own controls, which act on the video directly. */
const nativeControls = (video: HTMLVideoElement) =>
  Boolean((video as HTMLVideoElement & { webkitDisplayingFullscreen?: boolean }).webkitDisplayingFullscreen) &&
  document.visibilityState === 'visible';

/** Enough is loaded at `at` to play without stopping straight away. */
function canPlayFrom(video: HTMLVideoElement, at: number): boolean {
  if (video.seeking || video.readyState < 3) return false;
  if (video.readyState === 4) return true;
  const need = Math.min(at + 5, video.duration - 0.25);
  for (let i = 0; i < video.buffered.length; i++) {
    if (video.buffered.start(i) <= at + 0.25 && video.buffered.end(i) >= need) return true;
  }
  return false;
}

/**
 * Makes this browser's video do what the room says, and tells the room when it cannot.
 * Commands go to the room only from the user's own actions, never from the video's events.
 */
export function useSync({
  videoRef,
  movieId,
  room,
  userId,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  /** The film whose video element is on screen. */
  movieId: string | undefined;
  room: Room;
  userId: string;
}) {
  const { state, send, serverNow, session, connection } = room;
  const [started, setStarted] = useState(false);
  const latest = useRef<RoomState>(undefined);
  latest.current = state;

  /** True from our own play() until our own pause(): any other pause came from the browser. */
  const running = useRef(false);
  const interrupted = useRef(false);
  const reported = useRef('');
  const lastSeek = useRef(0);
  const live = connection === 'online' && movieId !== undefined && state?.movieId === movieId;

  const report = useCallback(
    (ready: boolean) => {
      const video = videoRef.current;
      const s = latest.current;
      if (!video || !s) return;
      const key = `${s.loadId}:${ready}`;
      // A stall is always worth saying while playing, even if it was said for this load before.
      if (reported.current === key && !(s.phase === 'playing' && !ready)) return;
      reported.current = key;
      send('room:status', { loadId: s.loadId, ready, position: video.currentTime });
    },
    [send, videoRef],
  );

  const stop = useCallback((video: HTMLVideoElement) => {
    running.current = false;
    if (!video.paused) video.pause();
  }, []);

  const play = useCallback(
    (video: HTMLVideoElement) => {
      running.current = true;
      video.play().catch((error: DOMException) => {
        // Pausing before play() settles is our own doing.
        if (error.name === 'AbortError') return;
        running.current = false;
        report(false);
        setStarted(false);
      });
    },
    [report],
  );

  useEffect(() => {
    reported.current = '';
  }, [session]);

  // Follow the room: stop on a position, or start at the agreed instant.
  useEffect(() => {
    const video = videoRef.current;
    const s = latest.current;
    if (!video || !s || !live) return;
    video.playbackRate = 1;
    if (s.phase !== 'playing') {
      stop(video);
      if (Math.abs(video.currentTime - s.position) > 0.05) video.currentTime = s.position;
      return;
    }
    if (!started) return;
    const wait = s.anchorServerTime - serverNow();
    if (wait > 0) {
      stop(video);
      if (Math.abs(video.currentTime - s.position) > 0.05) video.currentTime = s.position;
    }
    const timer = setTimeout(() => {
      if (interrupted.current) return;
      const target = positionAt(s, serverNow());
      if (Math.abs(video.currentTime - target) > DRIFT_IGNORE_S) video.currentTime = target;
      play(video);
    }, Math.max(0, wait));
    return () => clearTimeout(timer);
  }, [live, started, state?.phase, state?.anchorServerTime, state?.position, state?.loadId, session, serverNow, stop, play, videoRef]);

  // While stopped, say when we are ready. While playing, ease back towards the room's clock.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !live || !started) return;
    let ticks = 0;
    const timer = setInterval(() => {
      const s = latest.current;
      if (!s || interrupted.current) return;
      if (s.phase !== 'playing') {
        if (canPlayFrom(video, s.position) && Math.abs(video.currentTime - s.position) < 0.3) report(true);
        return;
      }
      if (++ticks % 4 || !running.current || video.paused || video.seeking || video.readyState < 3) return;
      const now = serverNow();
      if (now < s.anchorServerTime) return;
      const fix = correction(video.currentTime, positionAt(s, now), Date.now() - lastSeek.current);
      video.playbackRate = fix.kind === 'rate' ? fix.rate : 1;
      if (fix.kind === 'seek') {
        lastSeek.current = Date.now();
        video.currentTime = fix.to;
      }
    }, 250);
    return () => clearInterval(timer);
  }, [live, started, serverNow, report, videoRef]);

  // Buffering, and pauses that nobody asked for.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !live || !started) return;
    let stall: ReturnType<typeof setTimeout>;
    let recover: ReturnType<typeof setTimeout>;

    const waiting = () => {
      clearTimeout(stall);
      stall = setTimeout(() => {
        if (running.current && video.readyState < 3) report(false);
      }, STALL_MS);
    };
    const resumeSoon = () => {
      clearTimeout(recover);
      if (document.visibilityState !== 'visible') return;
      recover = setTimeout(() => (interrupted.current = false), RECOVER_MS);
    };
    const paused = () => {
      if (!running.current || !video.paused || video.ended) return;
      running.current = false;
      // The viewer pressed pause themselves: that is a command, not an interruption.
      if (nativeControls(video)) return void send('room:pause', { position: video.currentTime });
      interrupted.current = true;
      report(false);
      resumeSoon();
    };
    const visible = () => interrupted.current && resumeSoon();
    const played = () => {
      if (!running.current && nativeControls(video)) send('room:play');
    };
    let scrub: ReturnType<typeof setTimeout>;
    const seeking = () => {
      const s = latest.current;
      if (!s || !nativeControls(video)) return;
      const expected = () => positionAt(latest.current!, serverNow());
      if (Math.abs(video.currentTime - expected()) < SCRUB_S) return;
      if (!s.controllers.includes(userId)) return void (video.currentTime = expected());
      // Dragging fires this many times; send where the finger came to rest.
      lastSeek.current = Date.now();
      clearTimeout(scrub);
      scrub = setTimeout(() => send('room:seek', { position: video.currentTime }), SCRUB_SETTLE_MS);
    };

    video.addEventListener('waiting', waiting);
    video.addEventListener('pause', paused);
    video.addEventListener('play', played);
    video.addEventListener('seeking', seeking);
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearTimeout(stall);
      clearTimeout(recover);
      clearTimeout(scrub);
      interrupted.current = false;
      video.removeEventListener('waiting', waiting);
      video.removeEventListener('pause', paused);
      video.removeEventListener('play', played);
      video.removeEventListener('seeking', seeking);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [live, started, report, send, serverNow, userId, videoRef]);

  // Keyboard media keys and lock-screen controls act on the room, not just this video.
  useEffect(() => {
    if (!live || !('mediaSession' in navigator)) return;
    navigator.mediaSession.setActionHandler('play', () => send('room:play'));
    navigator.mediaSession.setActionHandler('pause', () =>
      send('room:pause', { position: videoRef.current?.currentTime ?? 0 }),
    );
    return () => {
      navigator.mediaSession.setActionHandler('play', null);
      navigator.mediaSession.setActionHandler('pause', null);
    };
  }, [live, send, videoRef]);

  /** Must run from a click: it is what lets the browser play sound later. */
  const start = useCallback(() => {
    const video = videoRef.current;
    if (video) {
      video.play().catch(() => {});
      video.pause();
    }
    reported.current = '';
    interrupted.current = false;
    setStarted(true);
  }, [videoRef]);

  const canSeek = Boolean(state?.controllers.includes(userId));
  const playing = state?.intent === 'play';
  const controller = useMemo<PlayerController>(
    () => ({
      onPlay: () => send('room:play'),
      onPause: (position) => send('room:pause', { position }),
      onSeek: (position) => send('room:seek', { position }),
      canSeek,
      rateLocked: true,
      playing,
    }),
    [send, canSeek, playing],
  );

  return { controller, started, start };
}
