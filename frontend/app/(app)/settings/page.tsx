'use client';

import { useSession } from '@/components/layout/Session';
import { AccountSection } from '@/components/settings/AccountSection';
import { PcSections } from '@/components/settings/PcSections';
import { PlayerSection } from '@/components/settings/PlayerSection';
import { UsersSection } from '@/components/settings/UsersSection';

export default function SettingsPage() {
  const { user } = useSession();
  return (
    <div className="space-y-10">
      <h1 className="text-4xl font-bold">Settings</h1>
      <AccountSection />
      <PlayerSection />
      {user.role === 'admin' && <UsersSection />}
      <PcSections />
    </div>
  );
}
