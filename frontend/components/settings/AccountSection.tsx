'use client';

import { useState, type FormEvent } from 'react';
import { useSession } from '@/components/layout/Session';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useToast } from '@/components/ui/Toast';
import { api, ApiError } from '@/services/api';

export function AccountSection() {
  const { user, reload } = useSession();
  const toast = useToast();
  const [busy, setBusy] = useState<'name' | 'password'>();

  async function submit(event: FormEvent<HTMLFormElement>, kind: 'name' | 'password') {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    setBusy(kind);
    try {
      if (kind === 'name') {
        await api('/api/users/me', { method: 'PATCH', json: { displayName: form.get('displayName') } });
        await reload();
        toast('Name saved');
      } else {
        await api('/api/auth/password', {
          method: 'POST',
          json: { currentPassword: form.get('currentPassword'), newPassword: form.get('newPassword') },
        });
        element.reset();
        toast('Password changed');
      }
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Could not save', 'error');
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <section className="space-y-4">
      <h2 className="text-2xl font-semibold">Your account</h2>
      <div className="grid gap-6 rounded-2xl bg-surface p-5 md:grid-cols-2">
        <form method="post" onSubmit={(e) => submit(e, 'name')} className="space-y-3">
          <Input label="Display name" name="displayName" defaultValue={user.displayName} maxLength={60} required />
          <Button type="submit" busy={busy === 'name'}>
            Save name
          </Button>
        </form>
        <form method="post" onSubmit={(e) => submit(e, 'password')} className="space-y-3">
          <Input label="Current password" name="currentPassword" type="password" autoComplete="current-password" required />
          <Input label="New password" name="newPassword" type="password" autoComplete="new-password" minLength={8} hint="At least 8 characters" required />
          <Button type="submit" variant="secondary" busy={busy === 'password'}>
            Change password
          </Button>
        </form>
      </div>
    </section>
  );
}
