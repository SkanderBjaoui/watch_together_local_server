'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { ImageUp, Pencil, Play, Trash2, Users } from 'lucide-react';
import type { MovieDto } from '@wt/shared';
import { useSession } from '@/components/layout/Session';
import { MetadataFields, readMetadata } from '@/components/movies/MetadataFields';
import { PlaybackTools } from '@/components/movies/PlaybackTools';
import { PlaybackBadge, Poster } from '@/components/movies/Poster';
import { SubtitleManager } from '@/components/subtitles/SubtitleManager';
import { Button, buttonClass } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { ErrorState, Spinner } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { useApi } from '@/hooks/useApi';
import { api, ApiError } from '@/services/api';
import { formatBytes, formatDuration } from '@/services/format';

export default function MoviePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const { user } = useSession();
  const { data: movie, error, reload, setData } = useApi<MovieDto>(`/api/movies/${id}`);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);

  const preparing = movie?.playback === 'preparing';
  useEffect(() => {
    if (!preparing) return;
    const timer = setInterval(reload, 2000);
    return () => clearInterval(timer);
  }, [preparing, reload]);

  if (error && !movie) return <ErrorState message={error} onRetry={reload} />;
  if (!movie) return <Spinner />;

  const playable = movie.playback === 'direct' || movie.playback === 'ready';
  const fail = (e: unknown) => toast(e instanceof ApiError ? e.message : 'That did not work', 'error');

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const metadata = readMetadata(new FormData(event.currentTarget));
    try {
      // Send an empty year as null so that it can be cleared.
      setData(await api<MovieDto>(`/api/movies/${id}`, { method: 'PATCH', json: { ...metadata, releaseYear: metadata.releaseYear ?? null } }));
      setEditing(false);
      toast('Saved');
    } catch (e) {
      fail(e);
    }
  }

  async function changePoster(file: File | undefined) {
    if (!file) return;
    const form = new FormData();
    form.set('file', file);
    try {
      setData(await api<MovieDto>(`/api/movies/${id}/poster`, { method: 'PUT', body: form }));
    } catch (e) {
      fail(e);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await api(`/api/movies/${id}`, { method: 'DELETE' });
      toast('Film deleted');
      router.push('/library');
    } catch (e) {
      setBusy(false);
      setDeleting(false);
      fail(e);
    }
  }

  return (
    <div className="space-y-10">
      <div className="grid gap-8 md:grid-cols-[16rem_1fr]">
        <Poster movie={movie} className="mx-auto w-48 ring-1 ring-line md:w-full" />
        <div className="min-w-0 space-y-4">
          <h1 dir="auto" className="text-4xl font-bold sm:text-5xl">
            {movie.displayName}
          </h1>
          <p className="text-muted">{[movie.releaseYear, movie.genre, formatDuration(movie.duration)].filter(Boolean).join(', ')}</p>
          {movie.description && (
            <p dir="auto" className="max-w-prose leading-relaxed">
              {movie.description}
            </p>
          )}
          <PlaybackBadge movie={movie} />
          {movie.playbackError && <p className="max-w-prose text-sm text-beam">{movie.playbackError}</p>}

          <div className="flex flex-wrap gap-2 pt-2">
            {playable && (
              <>
                <Link href={`/watch/${movie.id}`} className={buttonClass('primary')}>
                  <Play className="size-4" /> Play
                </Link>
                <Link href={`/rooms?movie=${movie.id}`} className={buttonClass('secondary')}>
                  <Users className="size-4" /> Watch together
                </Link>
              </>
            )}
            <Button variant="secondary" onClick={() => setEditing(true)}>
              <Pencil className="size-4" /> Edit details
            </Button>
            <label className={buttonClass('secondary', 'cursor-pointer focus-within:outline-2 focus-within:outline-beam')}>
              <ImageUp className="size-4" /> Change poster
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => void changePoster(e.target.files?.[0])} />
            </label>
            {(user.role === 'admin' || movie.uploadedById === user.id) && (
              <Button variant="ghost" onClick={() => setDeleting(true)}>
                <Trash2 className="size-4" /> Delete
              </Button>
            )}
          </div>

          <dl className="grid max-w-xl grid-cols-[auto_1fr] gap-x-6 gap-y-1 pt-4 text-sm text-muted">
            <dt>Original file</dt>
            <dd className="truncate text-screen">{movie.originalFilename}</dd>
            <dt>Size</dt>
            <dd className="text-screen">{formatBytes(movie.fileSize)}</dd>
            <dt>Video and audio</dt>
            <dd className="text-screen">{[movie.videoCodec, movie.audioCodec ?? 'no sound'].join(', ')}</dd>
          </dl>
        </div>
      </div>

      <SubtitleManager movieId={movie.id} />
      <PlaybackTools movie={movie} onChange={setData} />

      <Modal open={editing} title="Edit details" onClose={() => setEditing(false)}>
        <form method="post" onSubmit={save} className="space-y-3">
          <MetadataFields values={movie} />
          <Button type="submit">Save</Button>
        </form>
      </Modal>
      <ConfirmDialog
        open={deleting}
        busy={busy}
        title={`Delete ${movie.displayName}?`}
        message="The film file, its subtitles and poster are removed from the PC. This cannot be undone."
        confirmLabel="Delete film"
        onClose={() => setDeleting(false)}
        onConfirm={() => void remove()}
      />
    </div>
  );
}
