'use client';

import { createContext, useContext } from 'react';
import type { UserDto } from '@wt/shared';

export const SessionContext = createContext<{ user: UserDto; reload(): Promise<void> } | null>(null);

export function useSession() {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession must be used inside the app shell');
  return value;
}
