'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { Plus, Upload } from 'lucide-react';
import type { DashboardDto, RoomDto } from '@wt/shared';
import { useSession } from '@/components/layout/Session';
import { MovieCard, posterGridClass } from '@/components/movies/MovieGrid';
import { CreateRoom } from '@/components/rooms/CreateRoom';
import { Button, buttonClass } from '@/components/ui/Button';
import { EmptyState, ErrorState, Spinner } from '@/components/ui/States';
import { useApi } from '@/hooks/useApi';

function Shelf({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-3">
      <h2 className="text-2xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function RoomRow({ room }: { room: RoomDto }) {
  return (
    <li className="flex items-center gap-4 rounded-xl bg-surface p-4">
      <div className="min-w-0 flex-1">
        <p dir="auto" className="truncate font-semibold">
          {room.name}
        </p>
        <p dir="auto" className="truncate text-sm text-muted">
          {room.movie?.displayName ?? 'No film chosen'}
        </p>
      </div>
      <Link href={`/rooms/${room.inviteCode}`} className={buttonClass('secondary')}>
        Open
      </Link>
    </li>
  );
}

export default function HomePage() {
  const { user } = useSession();
  const { data, error, reload } = useApi<DashboardDto>('/api/dashboard');
  const [creating, setCreating] = useState(false);

  // Notice when the other person opens a room.
  useEffect(() => {
    const timer = setInterval(reload, 10_000);
    return () => clearInterval(timer);
  }, [reload]);

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-4xl font-bold">
          Welcome, <span dir="auto">{user.displayName}</span>
        </h1>
        <div className="flex gap-2">
          <Link href="/uploads" className={buttonClass('secondary')}>
            <Upload className="size-4" /> Upload a film
          </Link>
          <Button onClick={() => setCreating(true)}>
            <Plus className="size-4" /> New room
          </Button>
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={reload} />}
      {!data && !error && <Spinner />}

      {data?.activeRoom && (
        <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-surface p-5 ring-1 ring-beam">
          <span aria-hidden className="size-3 animate-pulse rounded-full bg-beam" />
          <div className="min-w-0 flex-1">
            <p dir="auto" className="truncate text-xl font-semibold">
              {data.activeRoom.name}
            </p>
            <p className="text-sm text-muted">
              {data.activeRoom.viewers.join(' and ')} watching{' '}
              <span dir="auto">{data.activeRoom.movie?.displayName}</span>
            </p>
          </div>
          <Link href={`/rooms/${data.activeRoom.inviteCode}`} className={buttonClass()}>
            Join them
          </Link>
        </div>
      )}

      {data && data.recentlyAdded.length === 0 && (
        <EmptyState title="No films yet" message="Upload one, then come back to watch it together." />
      )}

      {data && data.continueWatching.length > 0 && (
        <Shelf title="Continue watching">
          <div className={posterGridClass}>
            {data.continueWatching.map(({ movie, position }) => (
              <MovieCard key={movie.id} movie={movie} href={`/watch/${movie.id}`} progress={position / movie.duration} />
            ))}
          </div>
        </Shelf>
      )}

      {data && data.recentlyAdded.length > 0 && (
        <Shelf title="Recently added">
          <div className={posterGridClass}>
            {data.recentlyAdded.slice(0, 6).map((movie) => (
              <MovieCard key={movie.id} movie={movie} />
            ))}
          </div>
        </Shelf>
      )}

      {data && data.recentlyWatched.length > 0 && (
        <Shelf title="Recently watched">
          <div className={posterGridClass}>
            {data.recentlyWatched.slice(0, 6).map((movie) => (
              <MovieCard key={movie.id} movie={movie} />
            ))}
          </div>
        </Shelf>
      )}

      {data && (
        <Shelf title="Your rooms">
          {data.recentRooms.length === 0 ? (
            <EmptyState title="No rooms yet" message="Make one, send the link, and press play together." />
          ) : (
            <ul className="grid gap-2 md:grid-cols-2">
              {data.recentRooms.map((room) => (
                <RoomRow key={room.id} room={room} />
              ))}
            </ul>
          )}
        </Shelf>
      )}

      <CreateRoom open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}
