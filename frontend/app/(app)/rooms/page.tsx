'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Lock, Plus, Trash2 } from 'lucide-react';
import type { RoomDto } from '@wt/shared';
import { useSession } from '@/components/layout/Session';
import { CreateRoom } from '@/components/rooms/CreateRoom';
import { Button, buttonClass } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Modal';
import { EmptyState, ErrorState, Spinner } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { useApi } from '@/hooks/useApi';
import { api, ApiError } from '@/services/api';

function Rooms() {
  const { user } = useSession();
  const toast = useToast();
  const movieId = useSearchParams().get('movie') ?? undefined;
  const { data: rooms, error, reload } = useApi<RoomDto[]>('/api/rooms');
  const [creating, setCreating] = useState(Boolean(movieId));
  const [closing, setClosing] = useState<RoomDto>();

  // Show who is watching as it changes.
  useEffect(() => {
    const timer = setInterval(reload, 5000);
    return () => clearInterval(timer);
  }, [reload]);

  const close = async () => {
    try {
      await api(`/api/rooms/${closing!.id}`, { method: 'DELETE' });
      await reload();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Could not close the room', 'error');
    }
    setClosing(undefined);
  };

  const newRoom = (
    <Button onClick={() => setCreating(true)}>
      <Plus className="size-4" /> New room
    </Button>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-4xl font-bold">Rooms</h1>
        {newRoom}
      </div>

      {error && <ErrorState message={error} onRetry={reload} />}
      {!rooms && !error && <Spinner />}
      {rooms?.length === 0 && (
        <EmptyState title="No rooms yet" message="Make one, send the link, and press play together." action={newRoom} />
      )}

      <ul className="space-y-2">
        {rooms?.map((room) => (
          <li key={room.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-surface p-4">
            <div className="min-w-0 flex-1">
              <h2 className="flex items-center gap-2 text-lg font-semibold">
                <span dir="auto" className="truncate">
                  {room.name}
                </span>
                {room.needsPassword && <Lock aria-label="Has a password" className="size-4 text-muted" />}
              </h2>
              <p className="truncate text-sm text-muted">
                <span dir="auto">{room.movie?.displayName ?? 'No film chosen'}</span>, hosted by {room.hostName}
              </p>
              {room.viewers.length > 0 && <p className="text-sm text-beam">{room.viewers.join(' and ')} watching now</p>}
            </div>
            <Link href={`/rooms/${room.inviteCode}`} className={buttonClass('secondary')}>
              Open
            </Link>
            {(user.role === 'admin' || room.hostId === user.id) && (
              <Button variant="ghost" className="px-2" aria-label={`Close ${room.name}`} onClick={() => setClosing(room)}>
                <Trash2 className="size-4" />
              </Button>
            )}
          </li>
        ))}
      </ul>

      <CreateRoom open={creating} movieId={movieId} onClose={() => setCreating(false)} />
      <ConfirmDialog
        open={Boolean(closing)}
        title="Close this room?"
        message={`“${closing?.name}” and its invite link will stop working. The film stays in the library.`}
        confirmLabel="Close room"
        onConfirm={close}
        onClose={() => setClosing(undefined)}
      />
    </div>
  );
}

export default function RoomsPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Rooms />
    </Suspense>
  );
}
