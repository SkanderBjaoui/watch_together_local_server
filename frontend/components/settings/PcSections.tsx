'use client';

import { useState, type FormEvent } from 'react';
import type { StatusDto } from '@wt/shared';
import { useSession } from '@/components/layout/Session';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { ErrorState, Spinner } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { useApi } from '@/hooks/useApi';
import { api, ApiError } from '@/services/api';
import { formatBytes } from '@/services/format';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="space-y-4">
      <h2 className="text-2xl font-semibold">{title}</h2>
      <div className="space-y-4 rounded-2xl bg-surface p-5">{children}</div>
    </section>
  );
}

function Facts({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted">{label}</dt>
          <dd className="break-all">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const uptime = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} h ${minutes % 60} min` : `${Math.floor(hours / 24)} days`;
};

/** Everything about the PC that holds the films. */
export function PcSections() {
  const { user } = useSession();
  const admin = user.role === 'admin';
  const toast = useToast();
  const { data, error, reload, setData } = useApi<StatusDto>('/api/settings/status');
  const [busy, setBusy] = useState(false);

  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return <Spinner />;

  const save = async (json: object, done: string) => {
    setBusy(true);
    try {
      setData(await api<StatusDto>('/api/settings', { method: 'PUT', json }));
      toast(done);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Could not save', 'error');
      await reload();
    }
    setBusy(false);
  };
  const changeFolder = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void save({ storageFolder: new FormData(event.currentTarget).get('storageFolder') }, 'Storage folder changed');
  };
  const { tailscale } = data;

  return (
    <>
      <Section title="Storage">
        <Facts
          rows={[
            ['Films and files', formatBytes(data.storage.usedBytes)],
            ['Free on that drive', data.storage.freeBytes === null ? 'Drive not found' : formatBytes(data.storage.freeBytes)],
          ]}
        />
        {admin && (
          <>
            <form method="post" onSubmit={changeFolder} className="space-y-3">
              <Input
                label="Storage folder"
                name="storageFolder"
                defaultValue={data.storage.folder}
                key={data.storage.folder}
                hint="To move it: stop uploads, move the whole folder yourself, then enter its new place here."
                required
              />
              <Button type="submit" variant="secondary" busy={busy}>
                Use this folder
              </Button>
            </form>
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-beam"
                checked={data.conversionEnabled}
                onChange={(e) => {
                  const conversionEnabled = e.target.checked;
                  // Move the box at once; a failed save reloads the real value.
                  setData({ ...data, conversionEnabled });
                  void save({ conversionEnabled }, conversionEnabled ? 'Converting allowed' : 'Converting switched off');
                }}
              />
              <span>
                Allow converting films
                <span className="block text-muted" aria-hidden>
                  Converting uses the PC heavily and takes a while. Repackaging is always allowed.
                </span>
              </span>
            </label>
          </>
        )}
      </Section>

      <Section title="Server">
        <Facts
          rows={[
            ['Running for', uptime(data.server.uptime)],
            ['Version', data.server.version],
            ['FFmpeg', data.server.ffmpeg ?? 'Not found. Films cannot be checked or converted.'],
          ]}
        />
      </Section>

      <Section title="Remote access">
        <Facts
          rows={[
            ['Tailscale', !tailscale.installed ? 'Not installed' : tailscale.running ? 'Connected' : 'Installed, not connected'],
            ...(tailscale.url ? [['Address', tailscale.url] as [string, string]] : []),
          ]}
        />
        <p className="text-sm text-muted">
          {tailscale.url
            ? 'The address works once “tailscale serve” is running on the PC, and only for devices you have shared it with.'
            : 'Follow docs/SETUP.md on the PC to reach WatchTogether from elsewhere.'}
        </p>
      </Section>
    </>
  );
}
