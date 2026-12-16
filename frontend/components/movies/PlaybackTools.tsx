'use client';

import { useState } from 'react';
import { Minimize2, RefreshCw, Trash2, Wand2 } from 'lucide-react';
import type { MovieDto } from '@wt/shared';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { api, ApiError } from '@/services/api';

/** Makes a film playable, or makes a lighter copy for a slow connection. The original is never changed. */
export function PlaybackTools({ movie, onChange }: { movie: MovieDto; onChange(movie: MovieDto): void }) {
  const toast = useToast();
  const [removing, setRemoving] = useState(false);
  const broken = movie.playback === 'needs_convert' || movie.playback === 'failed';

  async function call(path: string, init: { method: string; json?: unknown }) {
    try {
      onChange(await api<MovieDto>(`/api/movies/${movie.id}${path}`, init));
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'That did not work', 'error');
    }
  }
  const convert = (preset: 'remux' | 'full' | 'small') => void call('/convert', { method: 'POST', json: { preset } });

  if (movie.playback === 'preparing') {
    return (
      <section className="space-y-2 rounded-2xl bg-surface p-5">
        <h2 className="text-xl font-semibold">Preparing this film</h2>
        <div role="progressbar" aria-valuenow={movie.prepareProgress} aria-valuemin={0} aria-valuemax={100} aria-label="Preparation" className="h-1.5 overflow-hidden rounded-full bg-raised">
          <div className="h-full bg-beam transition-[width]" style={{ width: `${movie.prepareProgress}%` }} />
        </div>
        <p className="text-sm text-muted">You can leave this page. One film is prepared at a time.</p>
      </section>
    );
  }

  return (
    <section className="space-y-3 rounded-2xl bg-surface p-5">
      <h2 className="text-xl font-semibold">Playback</h2>
      <p className="max-w-prose text-sm text-muted">
        {broken
          ? 'Converting makes a copy that browsers can play. It takes a while and uses extra disk space. Your original file is kept.'
          : 'If your connection is slow, a smaller copy stops the picture from pausing to load. Your original file is kept.'}
      </p>
      <div className="flex flex-wrap gap-2">
        {movie.playback === 'failed' && (
          <Button variant="secondary" onClick={() => convert('remux')}>
            <RefreshCw className="size-4" /> Repackage again
          </Button>
        )}
        {broken && (
          <Button onClick={() => convert('full')}>
            <Wand2 className="size-4" /> Convert at full quality
          </Button>
        )}
        <Button variant="secondary" onClick={() => convert('small')}>
          <Minimize2 className="size-4" /> Make a smaller copy
        </Button>
        {movie.hasPreparedCopy && (
          <Button variant="ghost" onClick={() => setRemoving(true)}>
            <Trash2 className="size-4" /> Remove the prepared copy
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={removing}
        title="Remove the prepared copy?"
        message="The original file stays. If the original cannot play in a browser, the film will need preparing again."
        confirmLabel="Remove copy"
        onClose={() => setRemoving(false)}
        onConfirm={() => {
          setRemoving(false);
          void call('/prepared', { method: 'DELETE' });
        }}
      />
    </section>
  );
}
