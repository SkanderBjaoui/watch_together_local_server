'use client';

import { useParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { RoomDto } from '@wt/shared';
import { RoomView } from '@/components/rooms/RoomView';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { ErrorState, Spinner } from '@/components/ui/States';
import { useApi } from '@/hooks/useApi';
import { api, ApiError } from '@/services/api';

export default function RoomPage() {
  const { code } = useParams<{ code: string }>();
  const { data: room, error, reload, setData } = useApi<RoomDto>(`/api/rooms/${code}`);
  const [refused, setRefused] = useState<string>();
  const [busy, setBusy] = useState(false);
  const tried = useRef(false);

  const join = useCallback(
    async (password?: string) => {
      setBusy(true);
      setRefused(undefined);
      try {
        setData(await api<RoomDto>(`/api/rooms/${code}/join`, { method: 'POST', json: { password } }));
      } catch (e) {
        setRefused(e instanceof ApiError ? e.message : 'Something went wrong');
      }
      setBusy(false);
    },
    [code, setData],
  );

  // Without a password the invite link is all it takes.
  useEffect(() => {
    if (!room || room.isMember || room.needsPassword || tried.current) return;
    tried.current = true;
    void join();
  }, [room, join]);

  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!room) return <Spinner />;
  if (room.isMember) return <RoomView info={room} />;
  if (!room.needsPassword) return refused ? <ErrorState message={refused} onRetry={() => void join()} /> : <Spinner label="Joining the room" />;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void join(String(new FormData(event.currentTarget).get('password')));
  };
  return (
    <form method="post" onSubmit={submit} className="mx-auto max-w-sm space-y-4 rounded-2xl bg-surface p-6">
      <h1 dir="auto" className="text-2xl font-bold">
        {room.name}
      </h1>
      <Input label="Room password" name="password" type="password" required autoComplete="off" />
      {refused && (
        <p role="alert" className="text-sm text-danger">
          {refused}
        </p>
      )}
      <Button type="submit" busy={busy} className="w-full">
        Join
      </Button>
    </form>
  );
}
