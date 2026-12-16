'use client';

import { useSession } from '@/components/layout/Session';
import { AccountSection } from '@/components/settings/AccountSection';
import { UsersSection } from '@/components/settings/UsersSection';

export default function SettingsPage() {
  const { user } = useSession();
  return (
    <div className="space-y-10">
      <h1 className="text-4xl font-bold">Settings</h1>
      <AccountSection />
      {user.role === 'admin' && <UsersSection />}
    </div>
  );
}
