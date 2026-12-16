'use client';

import Link from 'next/link';
import { useState, type DragEvent, type FormEvent } from 'react';
import { RotateCcw, UploadCloud, X } from 'lucide-react';
import { VIDEO_EXTENSIONS, type UploadDto } from '@wt/shared';
import { MetadataFields, readMetadata } from '@/components/movies/MetadataFields';
import { useUploads, type UploadJob } from '@/components/movies/UploadProvider';
import { Button, buttonClass } from '@/components/ui/Button';
import { Field, fieldClass } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { useApi } from '@/hooks/useApi';
import { api } from '@/services/api';
import { formatBytes, formatDuration, guessMetadata } from '@/services/format';

const isVideo = (file: File) => VIDEO_EXTENSIONS.some((ext) => file.name.toLowerCase().endsWith(ext));

export default function UploadsPage() {
  const { jobs, add, cancel, retry, dismiss } = useUploads();
  const toast = useToast();
  const { data: unfinished, reload } = useApi<UploadDto[]>('/api/uploads');
  const [queue, setQueue] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const next = queue[0];

  function choose(files: FileList | null) {
    const all = Array.from(files ?? []);
    const videos = all.filter(isVideo);
    if (videos.length < all.length) toast(`Only video files can be uploaded (${VIDEO_EXTENSIONS.join(' ')})`, 'error');
    setQueue((q) => [...q, ...videos]);
  }

  function drop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    choose(event.dataTransfer.files);
  }

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const poster = form.get('poster') as File;
    add(next, readMetadata(form), poster?.size ? poster : undefined);
    setQueue((q) => q.slice(1));
  }

  async function discard(uploadId: string) {
    await api(`/api/uploads/${uploadId}`, { method: 'DELETE' }).catch(() => toast('Could not discard it', 'error'));
    await reload();
  }

  const activeNames = new Set(jobs.map((j) => j.filename));
  const paused = unfinished?.filter((u) => !activeNames.has(u.filename)) ?? [];

  return (
    <div className="space-y-8">
      <h1 className="text-4xl font-bold">Uploads</h1>

      <label
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={drop}
        className={`flex cursor-pointer flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-6 py-16 text-center transition focus-within:border-beam ${dragging ? 'border-beam bg-beam/5' : 'border-line hover:border-muted'}`}
      >
        <UploadCloud aria-hidden className="size-10 text-beam" />
        <span className="font-display text-xl font-semibold">Drop films here, or choose files</span>
        <span className="max-w-md text-sm text-muted">
          {VIDEO_EXTENSIONS.join(' ')}. Large files are fine, and an interrupted upload picks up where it stopped.
        </span>
        <input
          type="file"
          multiple
          accept={VIDEO_EXTENSIONS.join(',')}
          className="sr-only"
          onChange={(e) => {
            choose(e.target.files);
            e.target.value = '';
          }}
        />
      </label>

      {jobs.length > 0 && (
        <ul className="space-y-3">
          {jobs.map((job) => (
            <JobRow key={job.key} job={job} onCancel={() => cancel(job.key)} onRetry={() => retry(job.key)} onDismiss={() => dismiss(job.key)} />
          ))}
        </ul>
      )}

      {paused.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-2xl font-semibold">Unfinished</h2>
          <p className="text-sm text-muted">Choose the same file again to carry on from where it stopped.</p>
          <ul className="divide-y divide-line rounded-2xl bg-surface">
            {paused.map((u) => (
              <li key={u.uploadId} className="flex items-center gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{u.filename}</p>
                  <p className="text-sm text-muted">
                    {formatBytes(u.received)} of {formatBytes(u.size)}
                  </p>
                </div>
                <Button variant="ghost" onClick={() => void discard(u.uploadId)}>
                  Discard
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Modal open={Boolean(next)} title="About this film" onClose={() => setQueue((q) => q.slice(1))}>
        {next && (
          <form method="post" key={`${next.name}-${next.size}-${queue.length}`} onSubmit={start} className="space-y-3">
            <p className="truncate text-sm text-muted">
              {next.name}, {formatBytes(next.size)}
            </p>
            <MetadataFields values={guessMetadata(next.name)} />
            <Field label="Poster" hint="Optional. Without one, a frame from the film is used.">
              <input type="file" name="poster" accept="image/jpeg,image/png,image/webp" className={fieldClass} />
            </Field>
            <Button type="submit">Start upload</Button>
          </form>
        )}
      </Modal>
    </div>
  );
}

function JobRow({ job, onCancel, onRetry, onDismiss }: { job: UploadJob; onCancel(): void; onRetry(): void; onDismiss(): void }) {
  const percent = job.size ? Math.floor((job.sent / job.size) * 100) : 0;
  const left = job.speed > 0 ? (job.size - job.sent) / job.speed : 0;
  return (
    <li className="space-y-2 rounded-2xl bg-surface p-4">
      <div className="flex items-center gap-3">
        <p dir="auto" className="min-w-0 flex-1 truncate font-medium">
          {job.name}
        </p>
        {job.status === 'done' && (
          <Link href={`/movies/${job.movieId}`} className={buttonClass('secondary')}>
            View film
          </Link>
        )}
        {job.status === 'failed' && (
          <Button variant="secondary" onClick={onRetry}>
            <RotateCcw className="size-4" /> Resume
          </Button>
        )}
        <Button
          variant="ghost"
          className="px-2"
          aria-label={job.status === 'uploading' ? 'Cancel upload' : 'Remove from list'}
          onClick={job.status === 'done' ? onDismiss : onCancel}
        >
          <X className="size-4" />
        </Button>
      </div>
      <div
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`Upload of ${job.name}`}
        className="h-1.5 overflow-hidden rounded-full bg-raised"
      >
        <div className={`h-full transition-[width] ${job.status === 'failed' ? 'bg-danger' : 'bg-beam'}`} style={{ width: `${percent}%` }} />
      </div>
      <p className={`text-sm ${job.status === 'failed' ? 'text-danger' : 'text-muted'}`}>
        {job.status === 'failed' && job.error}
        {job.status === 'done' && `Uploaded, ${formatBytes(job.size)}`}
        {job.status === 'uploading' &&
          (job.sent >= job.size
            ? 'Checking the file'
            : `${percent}%, ${formatBytes(job.sent)} of ${formatBytes(job.size)}${job.speed ? `, ${formatBytes(job.speed)}/s, ${formatDuration(left)} left` : ''}`)}
      </p>
    </li>
  );
}
