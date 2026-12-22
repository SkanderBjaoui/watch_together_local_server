'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { Check, Link2 } from 'lucide-react';
import type { MovieDto, RoomDto, SubtitleDto } from '@wt/shared';
import { useSession } from '@/components/layout/Session';
import { VideoPlayer } from '@/components/player/VideoPlayer';
import { Button, buttonClass } from '@/components/ui/Button';
import { fieldClass } from '@/components/ui/Input';
import { EmptyState, ErrorState, Spinner } from '@/components/ui/States';
import { useApi } from '@/hooks/useApi';
import { useRoom } from '@/hooks/useRoom';
import { allowNotifications } from '@/services/notify';
import { useSync } from '@/hooks/useSync';
import { playableOnly } from './CreateRoom';
import { RoomChat } from './RoomChat';
import { Seats } from './Seats';

export function RoomView({ info }: { info: RoomDto }) {
  const { user } = useSession();
  const room = useRoom(info.inviteCode);
  const { state, connection } = room;
  const videoRef = useRef<HTMLVideoElement>(null);
  const [copied, setCopied] = useState(false);
  const [showLink, setShowLink] = useState(false);
  const [draft, setDraft] = useState('');

  // The version is in the address so that a replaced file is fetched afresh.
  const movie = useApi<MovieDto>(state?.movieId ? `/api/movies/${state.movieId}?v=${state.movieVersion}` : null);
  const subtitles = useApi<SubtitleDto[]>(state?.movieId ? `/api/movies/${state.movieId}/subtitles` : null);
  // While a new film loads, the old data is still here; only show a matching pair.
  const film = movie.data && movie.data.id === state?.movieId && movie.data.version >= state.movieVersion ? movie.data : undefined;
  const tracks = film && subtitles.data?.every((s) => s.movieId === film.id) ? subtitles.data : undefined;

  const canChoose = Boolean(state?.controllers.includes(user.id));
  const movies = useApi<MovieDto[]>(canChoose ? '/api/movies' : null);
  const { controller, started, start } = useSync({ videoRef, movieId: tracks ? film?.id : undefined, room, userId: user.id });

  if (connection === 'closed') {
    return (
      <EmptyState
        title="This room was closed"
        message="The film is still in the library."
        action={
          <Link href="/rooms" className={buttonClass()}>
            See rooms
          </Link>
        }
      />
    );
  }
  if (connection === 'replaced') {
    return (
      <EmptyState
        title="You opened this room somewhere else"
        message="One screen per person. This one has stepped aside."
        action={<Button onClick={room.reconnect}>Watch here instead</Button>}
      />
    );
  }
  if (room.error) return <ErrorState message={room.error} onRetry={room.reconnect} />;
  if (!state) return <Spinner label="Joining the room" />;

  const link = `${location.origin}/rooms/${info.inviteCode}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setShowLink(true);
    }
  };

  const loading = state.members.filter((m) => m.connected && !m.ready && m.userId !== user.id);
  const banner =
    connection !== 'online'
      ? 'Reconnecting'
      : state.phase === 'waiting' && started
        ? loading.length
          ? `Waiting for ${loading.map((m) => m.displayName).join(' and ')}`
          : 'Loading'
        : undefined;

  const overlay = (
    <>
      {!started && (
        <div className="absolute inset-0 grid place-content-center gap-3 bg-black/75 p-4 text-center">
          <Button
            className="mx-auto min-h-12 px-6 text-base"
            onClick={() => {
              start();
              allowNotifications();
            }}
          >
            Start watching
          </Button>
          <p className="text-sm text-muted">The film waits until you are in.</p>
        </div>
      )}
      {banner && (
        <p role="status" className="pointer-events-none absolute inset-x-0 top-3 mx-auto w-fit rounded-full bg-black/80 px-4 py-1.5 text-sm">
          {banner}
        </p>
      )}
      {started && <RoomChat room={room} userId={user.id} draft={draft} setDraft={setDraft} />}
    </>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 dir="auto" className="text-3xl font-bold">
          {info.name}
        </h1>
        <Button variant="secondary" onClick={copy}>
          {copied ? <Check className="size-4" /> : <Link2 className="size-4" />}
          {copied ? 'Link copied' : 'Copy invite link'}
        </Button>
      </div>
      {showLink && <input readOnly aria-label="Invite link" value={link} onFocus={(e) => e.target.select()} className={fieldClass} />}

      {!state.movieId ? (
        <EmptyState
          title="No film chosen"
          message={canChoose ? 'Pick one below.' : 'The host has not picked a film yet.'}
        />
      ) : film && tracks ? (
        <VideoPlayer key={`${film.id}:${film.version}`} movie={film} subtitles={tracks} controller={controller} videoRef={videoRef} overlay={overlay} />
      ) : movie.error ? (
        <ErrorState message={movie.error} onRetry={() => void movie.reload()} />
      ) : (
        <Spinner label="Opening the film" />
      )}

      <Seats state={state} userId={user.id} />

      {canChoose && (
        <label className="block max-w-sm space-y-1.5">
          <span className="block text-sm font-medium">Film</span>
          <select
            className={fieldClass}
            value={state.movieId ?? ''}
            onChange={(e) => room.send('room:movie', { movieId: e.target.value || null })}
          >
            <option value="">No film</option>
            {playableOnly(movies.data).map((m) => (
              <option key={m.id} value={m.id}>
                {m.displayName}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
