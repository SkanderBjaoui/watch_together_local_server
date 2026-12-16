'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import type { MovieDto, RoomDto } from '@wt/shared';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useApi } from '@/hooks/useApi';
import { api, ApiError } from '@/services/api';

export const playableOnly = (movies: MovieDto[] | undefined) =>
  (movies ?? []).filter((m) => m.playback === 'direct' || m.playback === 'ready');

export function CreateRoom({ open, movieId, onClose }: { open: boolean; movieId?: string; onClose(): void }) {
  const router = useRouter();
  const movies = useApi<MovieDto[]>(open ? '/api/movies' : null);
  const [film, setFilm] = useState(movieId ?? '');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => setFilm(movieId ?? ''), [movieId]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(undefined);
    try {
      const room = await api<RoomDto>('/api/rooms', {
        method: 'POST',
        json: { name: form.get('name'), movieId: film || null, password: form.get('password') || undefined },
      });
      router.push(`/rooms/${room.inviteCode}`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong');
      setBusy(false);
    }
  };

  return (
    <Modal open={open} title="New room" onClose={onClose}>
      <form method="post" onSubmit={submit} className="space-y-4">
        <Input label="Room name" name="name" required maxLength={60} />
        <Select label="Film" value={film} onChange={(e) => setFilm(e.target.value)}>
          <option value="">Choose later</option>
          {playableOnly(movies.data).map((m) => (
            <option key={m.id} value={m.id}>
              {m.displayName}
            </option>
          ))}
        </Select>
        <Input label="Password (optional)" name="password" type="password" maxLength={200} autoComplete="new-password" />
        {(error ?? movies.error) && (
          <p role="alert" className="text-sm text-danger">
            {error ?? movies.error}
          </p>
        )}
        <div className="flex justify-end">
          <Button type="submit" busy={busy}>
            Create room
          </Button>
        </div>
      </form>
    </Modal>
  );
}
