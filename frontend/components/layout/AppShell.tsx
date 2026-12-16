'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { Clapperboard, Home, LogOut, Settings, Upload, Users } from 'lucide-react';
import { api } from '@/services/api';
import { Avatar } from './Avatar';
import { useSession } from './Session';

const links = [
  { href: '/', label: 'Home', icon: Home },
  { href: '/library', label: 'Library', icon: Clapperboard },
  { href: '/rooms', label: 'Rooms', icon: Users },
  { href: '/uploads', label: 'Uploads', icon: Upload },
  { href: '/settings', label: 'Settings', icon: Settings },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { user } = useSession();
  const active = (href: string) => (href === '/' ? pathname === '/' : pathname.startsWith(href));

  async function signOut() {
    await api('/api/auth/logout', { method: 'POST' });
    location.assign('/login');
  }

  return (
    <div className="min-h-dvh pb-20 md:pb-0">
      <header className="sticky top-0 z-30 border-b border-line/60 bg-night/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1400px] items-center gap-8 px-4 sm:px-8">
          <Link href="/" className="flex items-center gap-2 font-display text-lg font-bold">
            <span aria-hidden className="flex">
              <span className="size-3 rounded-full bg-beam" />
              <span className="-ml-1 size-3 rounded-full bg-guest mix-blend-screen" />
            </span>
            WatchTogether
          </Link>
          <nav aria-label="Main" className="hidden gap-1 md:flex">
            {links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                aria-current={active(l.href) ? 'page' : undefined}
                className={`rounded-lg px-3 py-2 text-sm font-medium transition ${active(l.href) ? 'bg-raised text-screen' : 'text-muted hover:text-screen'}`}
              >
                {l.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <span className="hidden text-sm text-muted sm:block">{user.displayName}</span>
            <Avatar user={user} />
            <button onClick={signOut} aria-label="Sign out" className="rounded-lg p-2 text-muted hover:bg-raised hover:text-screen">
              <LogOut className="size-5" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] px-4 py-8 sm:px-8">{children}</main>

      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-surface md:hidden">
        {links.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={active(href) ? 'page' : undefined}
            className={`flex flex-col items-center gap-1 py-2.5 text-[11px] ${active(href) ? 'text-beam' : 'text-muted'}`}
          >
            <Icon aria-hidden className="size-5" />
            {label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
