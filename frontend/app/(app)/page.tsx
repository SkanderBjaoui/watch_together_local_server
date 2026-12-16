'use client';

import Link from 'next/link';
import { useSession } from '@/components/layout/Session';
import { buttonClass } from '@/components/ui/Button';

export default function HomePage() {
  const { user } = useSession();
  return (
    <div className="space-y-6">
      <h1 className="text-4xl font-bold">Welcome, {user.displayName}</h1>
      <Link href="/library" className={buttonClass('primary')}>
        Open the library
      </Link>
    </div>
  );
}
