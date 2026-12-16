'use client';

import { useRef, useState } from 'react';
import type { UserSettingsDto } from '@wt/shared';
import { Select } from '@/components/ui/Input';
import { ErrorState, Spinner } from '@/components/ui/States';
import { useApi } from '@/hooks/useApi';
import { api, ApiError } from '@/services/api';

const colors = { '#ffffff': 'White', '#ffe45c': 'Yellow', '#7fe3ff': 'Blue', '#9dffa0': 'Green' };

export function PlayerSection() {
  const { data, error, reload, setData } = useApi<UserSettingsDto>('/api/me/settings');
  const [note, setNote] = useState<string>();
  const queue = useRef(Promise.resolve());

  const save = (change: Partial<UserSettingsDto>) => {
    setData((current) => current && { ...current, ...change });
    // One at a time, so an earlier answer cannot overwrite a later choice.
    queue.current = queue.current.then(async () => {
      try {
        await api('/api/me/settings', { method: 'PUT', json: change });
        setNote('Saved');
      } catch (e) {
        setNote(e instanceof ApiError ? e.message : 'Could not save');
      }
    });
  };

  return (
    <section aria-label="Player" className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-2xl font-semibold">Player</h2>
        <span role="status" className="text-sm text-muted">
          {note}
        </span>
      </div>
      {error && <ErrorState message={error} onRetry={reload} />}
      {!data && !error && <Spinner />}
      {data && (
        <div className="space-y-4 rounded-2xl bg-surface p-5">
          <p className="text-sm text-muted">Your own starting choices. They never change what the other person sees.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label="Subtitle size" value={data.subtitleSize} onChange={(e) => save({ subtitleSize: e.target.value as UserSettingsDto['subtitleSize'] })}>
              <option value="small">Small</option>
              <option value="medium">Medium</option>
              <option value="large">Large</option>
            </Select>
            <Select label="Subtitle color" value={data.subtitleColor} onChange={(e) => save({ subtitleColor: e.target.value })}>
              {Object.entries(colors).map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </Select>
            <Select label="Subtitle background" value={data.subtitleBackground} onChange={(e) => save({ subtitleBackground: e.target.value as UserSettingsDto['subtitleBackground'] })}>
              <option value="none">None</option>
              <option value="semi">Semi-transparent</option>
              <option value="solid">Solid</option>
            </Select>
            <Select label="Speed when watching alone" value={String(data.playbackRate)} onChange={(e) => save({ playbackRate: Number(e.target.value) })}>
              {[0.5, 0.75, 1, 1.25, 1.5, 2].map((rate) => (
                <option key={rate} value={rate}>
                  {rate}×
                </option>
              ))}
            </Select>
          </div>
          <label className="block space-y-1.5">
            <span className="block text-sm font-medium">Starting volume</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={data.volume}
              onChange={(e) => save({ volume: Number(e.target.value), muted: false })}
              className="w-full max-w-xs accent-beam"
            />
          </label>
        </div>
      )}
    </section>
  );
}
