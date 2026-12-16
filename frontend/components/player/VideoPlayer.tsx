'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Captions, Gauge, Loader2, Maximize, Minimize, Pause, Play, RotateCcw, RotateCw, Volume2, VolumeX } from 'lucide-react';
import type { MovieDto, SubtitleDto } from '@wt/shared';
import { usePlayerSettings } from '@/hooks/usePlayerSettings';
import { formatDuration } from '@/services/format';
import { resumePoint, shortcutFor } from '@/services/player';
import { CueStyle, useAssSubtitle, VttTrack } from './SubtitleLayer';
import { SubtitleMenu } from './SubtitleMenu';

/**
 * Who decides what the film does. The player only reports what the user asked for;
 * it never plays, pauses or seeks by itself, so a room can apply the same change to everyone.
 */
export interface PlayerController {
  onPlay(): void;
  onPause(position: number): void;
  onSeek(position: number): void;
  canSeek: boolean;
  rateLocked: boolean;
  /** In a room, what was asked for, which may be ahead of the picture while someone loads. */
  playing?: boolean;
}

const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];
const HIDE_AFTER_MS = 3000;

export function VideoPlayer({
  movie,
  subtitles,
  controller,
  videoRef,
  resume = false,
  overlay,
  onFailure,
}: {
  movie: MovieDto;
  subtitles: SubtitleDto[];
  controller: PlayerController;
  videoRef: RefObject<HTMLVideoElement | null>;
  /** Start from where this user last stopped. */
  resume?: boolean;
  overlay?: ReactNode;
  /** The film stopped loading; its details may have changed. */
  onFailure?(): void;
}) {
  const settings = usePlayerSettings(movie.id);
  const container = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(true);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(movie.duration);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<string>();
  const [drag, setDrag] = useState<number>();
  const [active, setActive] = useState(true);
  const [menu, setMenu] = useState<'subtitles' | 'speed'>();
  const [fullscreen, setFullscreen] = useState(false);
  const [metadata, setMetadata] = useState(false);
  const resumed = useRef(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const selected = subtitles.find((s) => s.id === settings.selectedSubtitleId);
  useAssSubtitle(videoRef, selected);

  const playing = controller.playing ?? !paused;
  const visible = active || !playing || Boolean(menu);

  const wake = useCallback(() => {
    setActive(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setActive(false), HIDE_AFTER_MS);
  }, []);
  useEffect(() => {
    wake();
    return () => clearTimeout(hideTimer.current);
  }, [wake]);

  // Personal sound and speed, applied to this browser only.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = settings.volume;
    video.muted = settings.muted;
  }, [settings.volume, settings.muted, videoRef]);
  useEffect(() => {
    const video = videoRef.current;
    if (video && !controller.rateLocked) video.playbackRate = settings.rate;
  }, [settings.rate, controller.rateLocked, metadata, videoRef]);

  useEffect(() => {
    const video = videoRef.current;
    if (!resume || resumed.current || !settings.ready || !metadata || !video) return;
    resumed.current = true;
    const at = resumePoint(settings.lastPosition, video.duration);
    if (at) video.currentTime = at;
  }, [resume, settings.ready, settings.lastPosition, metadata, videoRef]);

  // Remember the position while watching and on the way out.
  const save = useRef(settings.savePosition);
  save.current = settings.savePosition;
  useEffect(() => {
    const video = videoRef.current;
    const store = () => {
      if (video && video.currentTime > 0) save.current(video.currentTime);
    };
    const timer = setInterval(() => !video?.paused && store(), 10_000);
    window.addEventListener('pagehide', store);
    return () => {
      clearInterval(timer);
      window.removeEventListener('pagehide', store);
      store();
    };
  }, [videoRef]);

  useEffect(() => {
    const changed = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);

  const toggle = () => {
    const video = videoRef.current;
    if (!video) return;
    if (playing) controller.onPause(video.currentTime);
    else controller.onPlay();
    wake();
  };
  const seekTo = (position: number) => {
    if (!controller.canSeek) return;
    controller.onSeek(Math.min(Math.max(position, 0), duration));
    wake();
  };
  const skip = (seconds: number) => seekTo((videoRef.current?.currentTime ?? 0) + seconds);
  const setVolume = (volume: number) => settings.setSound(Math.min(Math.max(volume, 0), 1), volume <= 0);
  const toggleFullscreen = () => {
    if (document.fullscreenElement) return void document.exitFullscreen();
    if (container.current?.requestFullscreen) return void container.current.requestFullscreen();
    // iPhone only lets the video itself go full screen.
    (videoRef.current as HTMLVideoElement & { webkitEnterFullscreen?: () => void })?.webkitEnterFullscreen?.();
  };

  const onKey = useRef<(event: KeyboardEvent) => void>(() => {});
  onKey.current = (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement;
    const typing = target.matches('input:not([type=range]), textarea, select, [contenteditable=true]');
    // Space on a focused button should press that button.
    if (event.key === ' ' && target.matches('button, a')) return;
    const action = shortcutFor(event.key, typing);
    if (!action) return;
    event.preventDefault();
    if (action === 'toggle') toggle();
    if (action === 'back10') skip(-10);
    if (action === 'forward10') skip(10);
    if (action === 'volUp') setVolume(settings.volume + 0.1);
    if (action === 'volDown') setVolume(settings.volume - 0.1);
    if (action === 'mute') settings.setSound(settings.volume, !settings.muted);
    if (action === 'fullscreen') toggleFullscreen();
    if (action === 'subtitles') setMenu((m) => (m === 'subtitles' ? undefined : 'subtitles'));
    wake();
  };
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey.current(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const shownTime = drag ?? time;
  const commitDrag = () => {
    if (drag === undefined) return;
    seekTo(drag);
    setDrag(undefined);
  };
  const button = 'rounded-lg p-2 hover:bg-white/10 disabled:opacity-35';

  return (
    <div
      ref={container}
      onPointerMove={wake}
      onPointerDown={wake}
      className={`relative overflow-hidden bg-black ${fullscreen ? 'h-full' : 'aspect-video max-h-[max(16rem,calc(100dvh-11rem))] w-full rounded-xl'} ${visible ? '' : 'cursor-none'}`}
    >
      <CueStyle style={settings.style} raised={visible} />
      <video
        ref={videoRef}
        className="wt-video size-full"
        src={`/media/movies/${movie.id}?v=${movie.version}`}
        playsInline
        preload="auto"
        onClick={(e) => {
          // A tap on a phone only brings up the controls; a mouse click toggles.
          if ((e.nativeEvent as PointerEvent).pointerType !== 'touch') toggle();
        }}
        onPlay={() => setPaused(false)}
        onPause={(e) => {
          setPaused(true);
          if (e.currentTarget.currentTime > 0) settings.savePosition(e.currentTarget.currentTime);
        }}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onDurationChange={(e) => Number.isFinite(e.currentTarget.duration) && setDuration(e.currentTarget.duration)}
        onLoadedMetadata={() => setMetadata(true)}
        onWaiting={() => setLoading(true)}
        onSeeking={() => setLoading(true)}
        onSeeked={() => setLoading(false)}
        onPlaying={() => setLoading(false)}
        onCanPlay={() => {
          setLoading(false);
          setFailure(undefined);
        }}
        onError={(e) => {
          setLoading(false);
          onFailure?.();
          setFailure(
            e.currentTarget.error?.code === MediaError.MEDIA_ERR_NETWORK
              ? 'The connection dropped while loading the film.'
              : 'This browser cannot play this film. Try converting it from the film’s page.',
          );
        }}
      >
        {selected?.format === 'vtt' && <VttTrack subtitle={selected} videoRef={videoRef} />}
      </video>

      {loading && !failure && (
        <div role="status" aria-label="Loading" className="pointer-events-none absolute inset-0 grid place-items-center">
          <Loader2 className="size-12 animate-spin text-white/80" />
        </div>
      )}
      {failure && (
        <div role="alert" className="absolute inset-0 grid place-content-center gap-3 bg-black/90 p-6 text-center">
          <p>{failure}</p>
          <button
            className="mx-auto rounded-lg bg-raised px-4 py-2 text-sm font-semibold"
            onClick={() => {
              setFailure(undefined);
              videoRef.current?.load();
            }}
          >
            Try again
          </button>
        </div>
      )}
      {overlay}

      <div
        className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent px-3 pt-12 pb-2 transition-opacity ${visible ? '' : 'pointer-events-none opacity-0'}`}
      >
        <input
          type="range"
          aria-label="Seek"
          aria-valuetext={`${formatDuration(shownTime)} of ${formatDuration(duration)}`}
          min={0}
          max={duration || 0}
          step={0.1}
          value={shownTime}
          disabled={!controller.canSeek}
          onChange={(e) => setDrag(Number(e.target.value))}
          onPointerUp={commitDrag}
          onKeyUp={commitDrag}
          onBlur={commitDrag}
          className="h-1 w-full accent-beam"
        />
        <div className="flex items-center gap-1 text-sm">
          <button className={button} onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}>
            {playing ? <Pause className="size-5" /> : <Play className="size-5" />}
          </button>
          <button className={button} onClick={() => skip(-10)} disabled={!controller.canSeek} aria-label="Back 10 seconds">
            <RotateCcw className="size-5" />
          </button>
          <button className={button} onClick={() => skip(10)} disabled={!controller.canSeek} aria-label="Forward 10 seconds">
            <RotateCw className="size-5" />
          </button>
          <button className={button} onClick={() => settings.setSound(settings.volume, !settings.muted)} aria-label={settings.muted ? 'Unmute' : 'Mute'}>
            {settings.muted || settings.volume === 0 ? <VolumeX className="size-5" /> : <Volume2 className="size-5" />}
          </button>
          <input
            type="range"
            aria-label="Volume"
            min={0}
            max={1}
            step={0.05}
            value={settings.muted ? 0 : settings.volume}
            onChange={(e) => setVolume(Number(e.target.value))}
            className="hidden w-20 accent-beam sm:block"
          />
          <span className="ml-1 whitespace-nowrap tabular-nums max-sm:text-xs sm:ml-2">
            {formatDuration(shownTime)} <span className="text-white/60">/ {formatDuration(duration)}</span>
          </span>

          <div className="relative ml-auto flex items-center">
            {menu && (
              <div className="absolute right-0 bottom-12 max-sm:fixed max-sm:inset-x-2 max-sm:bottom-20 max-sm:z-40 max-sm:flex max-sm:justify-center">
                {/* A phone’s player is too short to hold the menu, so there it sits over the page. */}
                {menu === 'subtitles' ? (
                  <SubtitleMenu
                    subtitles={subtitles}
                    selected={settings.selectedSubtitleId}
                    style={settings.style}
                    onSelect={settings.selectSubtitle}
                    onStyle={settings.setStyle}
                  />
                ) : (
                  <ul role="menu" aria-label="Playback speed" className="w-28 rounded-xl bg-surface p-2 ring-1 ring-line">
                    {RATES.map((rate) => (
                      <li key={rate}>
                        <button
                          role="menuitemradio"
                          aria-checked={rate === settings.rate}
                          onClick={() => {
                            settings.setRate(rate);
                            setMenu(undefined);
                          }}
                          className={`w-full rounded-md px-2 py-1 text-left hover:bg-raised ${rate === settings.rate ? 'text-beam' : ''}`}
                        >
                          {rate}×
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <button
              // Speed cannot be changed in a room; on a phone the space is better used.
              className={`${button} ${controller.rateLocked ? 'max-sm:hidden' : ''}`}
              onClick={() => setMenu((m) => (m === 'speed' ? undefined : 'speed'))}
              disabled={controller.rateLocked}
              title={controller.rateLocked ? 'Speed stays at 1× while watching together' : undefined}
              aria-label="Playback speed"
              aria-expanded={menu === 'speed'}
            >
              <Gauge className="size-5" />
            </button>
            <button
              className={button}
              onClick={() => setMenu((m) => (m === 'subtitles' ? undefined : 'subtitles'))}
              aria-label="Subtitles"
              aria-expanded={menu === 'subtitles'}
            >
              <Captions className="size-5" />
            </button>
            <button className={button} onClick={toggleFullscreen} aria-label={fullscreen ? 'Exit full screen' : 'Full screen'}>
              {fullscreen ? <Minimize className="size-5" /> : <Maximize className="size-5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
