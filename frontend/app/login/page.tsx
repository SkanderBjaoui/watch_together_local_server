'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { api, ApiError } from '@/services/api';

export default function LoginPage() {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  // Until the script is running, submitting would only reload an empty form.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(undefined);
    try {
      await api('/api/auth/login', {
        method: 'POST',
        json: { username: form.get('username'), password: form.get('password') },
      });
      location.assign('/');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not sign in');
      setBusy(false);
    }
  }

  return (
    <main className="relative grid min-h-dvh items-center overflow-hidden px-6 py-12 lg:grid-cols-[1.2fr_1fr] lg:px-24">
      <div aria-hidden className="beam pointer-events-none absolute inset-0" />
      <div className="relative mb-10 lg:mb-0">
        <h1 className="text-5xl leading-[0.95] font-extrabold sm:text-7xl">
          Two seats.
          <br />
          One screen.
        </h1>
        <p className="mt-5 max-w-sm text-muted">Your own films, watched in step from wherever you both are.</p>
      </div>
      <form method="post" onSubmit={signIn} className="relative w-full max-w-sm space-y-4 rounded-2xl bg-surface/90 p-6 ring-1 ring-line">
        <Input label="Username" name="username" autoComplete="username" autoCapitalize="none" required />
        <Input label="Password" name="password" type="password" autoComplete="current-password" required />
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <Button type="submit" busy={busy} disabled={!ready} className="w-full">
          Sign in
        </Button>
      </form>
    </main>
  );
}
