'use client';

import type { ReactNode } from 'react';
import type { UserDto } from '@wt/shared';
import { AppShell } from '@/components/layout/AppShell';
import { SessionContext } from '@/components/layout/Session';
import { UploadProvider } from '@/components/movies/UploadProvider';
import { ErrorState, Spinner } from '@/components/ui/States';
import { useApi } from '@/hooks/useApi';

export default function SignedInLayout({ children }: { children: ReactNode }) {
  const { data, error, reload } = useApi<{ user: UserDto }>('/api/auth/me');

  if (error && !data) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return <Spinner />;

  return (
    <SessionContext.Provider value={{ user: data.user, reload }}>
      <UploadProvider>
        <AppShell>{children}</AppShell>
      </UploadProvider>
    </SessionContext.Provider>
  );
}
