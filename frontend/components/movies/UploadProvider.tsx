'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { MovieMetadata } from '@wt/shared';
import { useToast } from '@/components/ui/Toast';
import { api } from '@/services/api';
import { createUpload, UploadError } from '@/services/uploader';

export interface UploadJob {
  key: string;
  name: string;
  filename: string;
  size: number;
  sent: number;
  speed: number;
  status: 'uploading' | 'done' | 'failed';
  error?: string;
  movieId?: string;
}

interface Uploads {
  jobs: UploadJob[];
  add(file: File, metadata: MovieMetadata, poster?: File): void;
  cancel(key: string): void;
  retry(key: string): void;
  dismiss(key: string): void;
}

const UploadContext = createContext<Uploads | null>(null);

export function useUploads() {
  const value = useContext(UploadContext);
  if (!value) throw new Error('useUploads must be used inside UploadProvider');
  return value;
}

type Source = { file: File; metadata: MovieMetadata; poster?: File; task?: ReturnType<typeof createUpload> };

/** Lives in the signed-in layout so uploads keep running while you move between pages. */
export function UploadProvider({ children }: { children: ReactNode }) {
  const [jobs, setJobs] = useState<UploadJob[]>([]);
  const sources = useRef(new Map<string, Source>());
  const toast = useToast();

  const patch = (key: string, change: Partial<UploadJob>) =>
    setJobs((all) => all.map((j) => (j.key === key ? { ...j, ...change } : j)));

  const run = useCallback(
    async (key: string) => {
      const source = sources.current.get(key)!;
      const task = createUpload(source.file, source.metadata, {
        onProgress: (sent, _total, speed) => patch(key, { sent, speed }),
      });
      source.task = task;
      patch(key, { status: 'uploading', error: undefined });
      try {
        const movie = await task.start();
        if (source.poster) {
          const form = new FormData();
          form.set('file', source.poster);
          await api(`/api/movies/${movie.id}/poster`, { method: 'PUT', body: form }).catch(() =>
            toast('The film uploaded, but the poster did not. Add it from the film’s page.', 'error'),
          );
        }
        patch(key, { status: 'done', sent: source.file.size, movieId: movie.id });
        toast(`${movie.displayName} is in the library`);
      } catch (e) {
        // A cancelled job has already been removed from the list.
        if (sources.current.has(key)) {
          patch(key, { status: 'failed', error: e instanceof UploadError ? e.message : 'Upload failed' });
        }
      }
    },
    [toast],
  );

  const add = useCallback(
    (file: File, metadata: MovieMetadata, poster?: File) => {
      const key = crypto.randomUUID();
      sources.current.set(key, { file, metadata, poster });
      setJobs((all) => [
        ...all,
        { key, name: metadata.displayName, filename: file.name, size: file.size, sent: 0, speed: 0, status: 'uploading' },
      ]);
      void run(key);
    },
    [run],
  );

  const dismiss = useCallback((key: string) => {
    sources.current.delete(key);
    setJobs((all) => all.filter((j) => j.key !== key));
  }, []);

  const cancel = useCallback(
    (key: string) => {
      const task = sources.current.get(key)?.task;
      dismiss(key);
      void task?.cancel();
    },
    [dismiss],
  );

  const busy = jobs.some((j) => j.status === 'uploading');
  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);

  return (
    <UploadContext.Provider value={{ jobs, add, cancel, retry: (key) => void run(key), dismiss }}>
      {children}
    </UploadContext.Provider>
  );
}
