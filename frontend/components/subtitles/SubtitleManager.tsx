'use client';

import { useState, type FormEvent } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import type { SubtitleDto } from '@wt/shared';
import { useSession } from '@/components/layout/Session';
import { Button } from '@/components/ui/Button';
import { Field, fieldClass, Input, Select } from '@/components/ui/Input';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { ErrorState, Spinner } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { useApi } from '@/hooks/useApi';
import { api, ApiError } from '@/services/api';
import { guessSubtitle, LANGUAGES } from '@/services/format';

function LanguageSelect({ value, onChange }: { value: string; onChange(value: string): void }) {
  return (
    <Select label="Language" name="language" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Not specified</option>
      {LANGUAGES.map((l) => (
        <option key={l.code} value={l.code}>
          {l.name}
        </option>
      ))}
    </Select>
  );
}

export function SubtitleManager({ movieId }: { movieId: string }) {
  const { user } = useSession();
  const toast = useToast();
  const { data: subtitles, error, reload } = useApi<SubtitleDto[]>(`/api/movies/${movieId}/subtitles`);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<SubtitleDto>();
  const [deleting, setDeleting] = useState<SubtitleDto>();
  const [name, setName] = useState('');
  const [language, setLanguage] = useState('');
  const [busy, setBusy] = useState(false);

  const fail = (e: unknown) => toast(e instanceof ApiError ? e.message : 'That did not work', 'error');

  async function run(action: () => Promise<unknown>, close: () => void) {
    setBusy(true);
    try {
      await action();
      close();
      await reload();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    // The server reads the text fields before the file.
    const body = new FormData();
    body.set('displayName', name);
    body.set('language', language);
    body.set('file', form.get('file') as File);
    void run(() => api(`/api/movies/${movieId}/subtitles`, { method: 'POST', body }), () => setAdding(false));
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(
      () => api(`/api/subtitles/${editing!.id}`, { method: 'PATCH', json: { displayName: name, language } }),
      () => setEditing(undefined),
    );
  }

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-2xl font-semibold">Subtitles</h2>
        <Button
          variant="secondary"
          onClick={() => {
            setName('');
            setLanguage('');
            setAdding(true);
          }}
        >
          <Plus className="size-4" /> Add subtitle
        </Button>
      </div>
      {error && <ErrorState message={error} onRetry={reload} />}
      {!subtitles && !error && <Spinner />}
      {subtitles?.length === 0 && <p className="text-sm text-muted">No subtitles yet. Add an .srt, .vtt, .ass or .ssa file.</p>}
      {subtitles && subtitles.length > 0 && (
        <ul className="divide-y divide-line rounded-2xl bg-surface">
          {subtitles.map((s) => (
            <li key={s.id} className="flex items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p dir="auto" className="truncate font-medium">
                  {s.displayName}
                </p>
                <p className="truncate text-sm text-muted">{s.originalFilename}</p>
              </div>
              <Button
                variant="ghost"
                className="px-2"
                aria-label={`Rename ${s.displayName}`}
                onClick={() => {
                  setName(s.displayName);
                  setLanguage(s.language ?? '');
                  setEditing(s);
                }}
              >
                <Pencil className="size-4" />
              </Button>
              {(user.role === 'admin' || s.uploadedById === user.id) && (
                <Button variant="ghost" className="px-2" aria-label={`Delete ${s.displayName}`} onClick={() => setDeleting(s)}>
                  <Trash2 className="size-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <Modal open={adding} title="Add subtitle" onClose={() => setAdding(false)}>
        <form method="post" onSubmit={add} className="space-y-3">
          <Field label="File">
            <input
              type="file"
              name="file"
              accept=".srt,.vtt,.ass,.ssa"
              required
              className={fieldClass}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const guess = guessSubtitle(file.name);
                setName(guess.displayName);
                setLanguage(guess.language);
              }}
            />
          </Field>
          <Input label="Name shown in the player" name="displayName" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} dir="auto" required />
          <LanguageSelect value={language} onChange={setLanguage} />
          <Button type="submit" busy={busy}>
            Add subtitle
          </Button>
        </form>
      </Modal>
      <Modal open={Boolean(editing)} title="Rename subtitle" onClose={() => setEditing(undefined)}>
        <form method="post" onSubmit={save} className="space-y-3">
          <Input label="Name shown in the player" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} dir="auto" required />
          <LanguageSelect value={language} onChange={setLanguage} />
          <Button type="submit" busy={busy}>
            Save
          </Button>
        </form>
      </Modal>
      <ConfirmDialog
        open={Boolean(deleting)}
        busy={busy}
        title={`Delete ${deleting?.displayName}?`}
        message="Anyone watching with this subtitle will have subtitles turned off."
        confirmLabel="Delete subtitle"
        onClose={() => setDeleting(undefined)}
        onConfirm={() => void run(() => api(`/api/subtitles/${deleting!.id}`, { method: 'DELETE' }), () => setDeleting(undefined))}
      />
    </section>
  );
}
