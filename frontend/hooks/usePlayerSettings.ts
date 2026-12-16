'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { MoviePrefDto, SubtitleStyle, UserSettingsDto } from '@wt/shared';
import { api } from '@/services/api';

export interface PlayerSettings {
  ready: boolean;
  selectedSubtitleId: string | null;
  style: SubtitleStyle;
  volume: number;
  muted: boolean;
  rate: number;
  lastPosition: number;
  selectSubtitle(id: string | null): void;
  setStyle(style: SubtitleStyle): void;
  setSound(volume: number, muted: boolean): void;
  setRate(rate: number): void;
  savePosition(seconds: number): void;
}

const defaults: UserSettingsDto = {
  volume: 1,
  muted: false,
  playbackRate: 1,
  subtitleSize: 'medium',
  subtitleColor: '#ffffff',
  subtitleBackground: 'semi',
};

/** This user's own choices for one film. Nothing here is ever sent to a room. */
export function usePlayerSettings(movieId: string): PlayerSettings {
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState(defaults);
  const [pref, setPref] = useState<MoviePrefDto>({ selectedSubtitleId: null, subtitleSettings: null, lastPosition: 0 });
  const pending = useRef<Partial<UserSettingsDto>>({});
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    let alive = true;
    setReady(false);
    Promise.all([api<UserSettingsDto>('/api/me/settings'), api<MoviePrefDto>(`/api/me/movies/${movieId}`)])
      .then(([loadedSettings, loadedPref]) => {
        if (!alive) return;
        setSettings(loadedSettings);
        setPref(loadedPref);
      })
      // Playback still works with defaults if preferences cannot be loaded.
      .catch(() => {})
      .finally(() => alive && setReady(true));
    return () => {
      alive = false;
    };
  }, [movieId]);

  const saveMovie = useCallback(
    (change: Partial<MoviePrefDto>) =>
      void api(`/api/me/movies/${movieId}`, { method: 'PUT', json: change, keepalive: true }).catch(() => {}),
    [movieId],
  );

  // Sliders fire many times a second, so these are sent once things settle.
  const saveSettings = useCallback((change: Partial<UserSettingsDto>) => {
    setSettings((s) => ({ ...s, ...change }));
    Object.assign(pending.current, change);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const body = pending.current;
      pending.current = {};
      void api('/api/me/settings', { method: 'PUT', json: body }).catch(() => {});
    }, 500);
  }, []);

  return {
    ready,
    selectedSubtitleId: pref.selectedSubtitleId,
    style: pref.subtitleSettings ?? {
      size: settings.subtitleSize,
      color: settings.subtitleColor,
      background: settings.subtitleBackground,
    },
    volume: settings.volume,
    muted: settings.muted,
    rate: settings.playbackRate,
    lastPosition: pref.lastPosition,
    selectSubtitle: useCallback(
      (id: string | null) => {
        setPref((p) => ({ ...p, selectedSubtitleId: id }));
        saveMovie({ selectedSubtitleId: id });
      },
      [saveMovie],
    ),
    setStyle: useCallback(
      (style: SubtitleStyle) => {
        setPref((p) => ({ ...p, subtitleSettings: style }));
        saveMovie({ subtitleSettings: style });
      },
      [saveMovie],
    ),
    setSound: useCallback((volume: number, muted: boolean) => saveSettings({ volume, muted }), [saveSettings]),
    setRate: useCallback((playbackRate: number) => saveSettings({ playbackRate }), [saveSettings]),
    savePosition: useCallback((seconds: number) => saveMovie({ lastPosition: seconds }), [saveMovie]),
  };
}
