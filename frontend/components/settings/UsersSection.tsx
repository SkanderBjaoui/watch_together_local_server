'use client';

import { useState, type FormEvent } from 'react';
import { KeyRound, Trash2, UserPlus } from 'lucide-react';
import type { UserDto } from '@wt/shared';
import { Avatar } from '@/components/layout/Avatar';
import { useSession } from '@/components/layout/Session';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Input';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { ErrorState, Spinner } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { useApi } from '@/hooks/useApi';
import { api, ApiError } from '@/services/api';

export function UsersSection() {
  const { user: me } = useSession();
  const toast = useToast();
  const { data: users, error, reload } = useApi<UserDto[]>('/api/users');
  const [adding, setAdding] = useState(false);
  const [resetting, setResetting] = useState<UserDto>();
  const [removing, setRemoving] = useState<UserDto>();

  async function run(action: () => Promise<unknown>, done: string, close: () => void) {
    try {
      await action();
      toast(done);
      close();
      await reload();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Could not save', 'error');
    }
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const json = Object.fromEntries(new FormData(event.currentTarget));
    void run(() => api('/api/users', { method: 'POST', json }), 'Account created', () => setAdding(false));
  }

  function reset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const json = Object.fromEntries(new FormData(event.currentTarget));
    void run(() => api(`/api/users/${resetting!.id}`, { method: 'PATCH', json }), 'Password set', () => setResetting(undefined));
  }

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-2xl font-semibold">Accounts</h2>
        <Button variant="secondary" onClick={() => setAdding(true)}>
          <UserPlus className="size-4" /> Add account
        </Button>
      </div>
      {error && <ErrorState message={error} onRetry={reload} />}
      {!users && !error && <Spinner />}
      <ul className="divide-y divide-line rounded-2xl bg-surface">
        {users?.map((u) => (
          <li key={u.id} className="flex items-center gap-3 p-4">
            <Avatar user={u} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{u.displayName}</p>
              <p className="text-sm text-muted">
                {u.username}
                {u.role === 'admin' && ', admin'}
              </p>
            </div>
            {u.id !== me.id && (
              <>
                <Button variant="ghost" onClick={() => setResetting(u)} aria-label={`Set a new password for ${u.displayName}`}>
                  <KeyRound className="size-4" />
                </Button>
                <Button variant="ghost" onClick={() => setRemoving(u)} aria-label={`Remove ${u.displayName}`}>
                  <Trash2 className="size-4" />
                </Button>
              </>
            )}
          </li>
        ))}
      </ul>

      <Modal open={adding} title="Add account" onClose={() => setAdding(false)}>
        <form method="post" onSubmit={add} className="space-y-3">
          <Input label="Username" name="username" autoCapitalize="none" required />
          <Input label="Display name" name="displayName" required />
          <Input label="Password" name="password" type="password" autoComplete="new-password" minLength={8} required />
          <Select label="Role" name="role" defaultValue="member">
            <option value="member">Member</option>
            <option value="admin">Admin</option>
          </Select>
          <Button type="submit">Create account</Button>
        </form>
      </Modal>
      <Modal open={Boolean(resetting)} title={`New password for ${resetting?.displayName}`} onClose={() => setResetting(undefined)}>
        <form method="post" onSubmit={reset} className="space-y-3">
          <Input label="New password" name="password" type="password" autoComplete="new-password" minLength={8} required />
          <Button type="submit">Set password</Button>
        </form>
      </Modal>
      <ConfirmDialog
        open={Boolean(removing)}
        title={`Remove ${removing?.displayName}?`}
        message="They will be signed out and their rooms and preferences deleted. Films they uploaded stay."
        confirmLabel="Remove account"
        onClose={() => setRemoving(undefined)}
        onConfirm={() => void run(() => api(`/api/users/${removing!.id}`, { method: 'DELETE' }), 'Account removed', () => setRemoving(undefined))}
      />
    </section>
  );
}
