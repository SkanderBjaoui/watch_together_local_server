'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { LayoutGrid, List, Upload } from 'lucide-react';
import type { MovieDto } from '@wt/shared';
import { MovieCard, MovieList, posterGridClass } from '@/components/movies/MovieGrid';
import { buttonClass } from '@/components/ui/Button';
import { fieldClass } from '@/components/ui/Input';
import { EmptyState, ErrorState, Spinner } from '@/components/ui/States';
import { useApi } from '@/hooks/useApi';

type Sort = 'added' | 'title' | 'year';

const sorters: Record<Sort, (a: MovieDto, b: MovieDto) => number> = {
  added: (a, b) => b.createdAt.localeCompare(a.createdAt),
  title: (a, b) => a.displayName.localeCompare(b.displayName),
  year: (a, b) => (b.releaseYear ?? 0) - (a.releaseYear ?? 0),
};

export default function LibraryPage() {
  const { data: movies, error, reload } = useApi<MovieDto[]>('/api/movies');
  const [query, setQuery] = useState('');
  const [genre, setGenre] = useState('');
  const [sort, setSort] = useState<Sort>('added');
  const [view, setView] = useState<'grid' | 'list'>('grid');

  useEffect(() => {
    if (localStorage.getItem('libraryView') === 'list') setView('list');
  }, []);
  const chooseView = (next: 'grid' | 'list') => {
    setView(next);
    localStorage.setItem('libraryView', next);
  };

  // Keep preparation progress moving while anything is still being prepared.
  const preparing = movies?.some((m) => m.playback === 'preparing');
  useEffect(() => {
    if (!preparing) return;
    const timer = setInterval(reload, 3000);
    return () => clearInterval(timer);
  }, [preparing, reload]);

  const genres = useMemo(() => [...new Set(movies?.flatMap((m) => (m.genre ? [m.genre] : [])))].sort(), [movies]);
  const shown = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return (movies ?? [])
      .filter((m) => m.displayName.toLocaleLowerCase().includes(needle) && (!genre || m.genre === genre))
      .sort(sorters[sort]);
  }, [movies, query, genre, sort]);

  const uploadLink = (
    <Link href="/uploads" className={buttonClass('primary')}>
      <Upload className="size-4" /> Upload a film
    </Link>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-4xl font-bold">Library</h1>
        {uploadLink}
      </div>

      {error && <ErrorState message={error} onRetry={reload} />}
      {!movies && !error && <Spinner />}
      {movies?.length === 0 && (
        <EmptyState title="No films yet" message="Upload one from this PC or any signed-in device." action={uploadLink} />
      )}

      {movies && movies.length > 0 && (
        <>
          <div className="flex flex-wrap gap-2">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name"
              aria-label="Search by name"
              className={`${fieldClass} min-w-48 flex-1`}
            />
            <select value={genre} onChange={(e) => setGenre(e.target.value)} aria-label="Genre" className={`${fieldClass} w-auto!`}>
              <option value="">All genres</option>
              {genres.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort by" className={`${fieldClass} w-auto!`}>
              <option value="added">Newest first</option>
              <option value="title">Name</option>
              <option value="year">Release year</option>
            </select>
            <div className="flex rounded-lg bg-surface p-1 ring-1 ring-line">
              {(['grid', 'list'] as const).map((v) => (
                <button
                  key={v}
                  onClick={() => chooseView(v)}
                  aria-pressed={view === v}
                  aria-label={`${v} view`}
                  className={`rounded-md px-2.5 ${view === v ? 'bg-raised text-screen' : 'text-muted'}`}
                >
                  {v === 'grid' ? <LayoutGrid className="size-4" /> : <List className="size-4" />}
                </button>
              ))}
            </div>
          </div>

          {shown.length === 0 ? (
            <EmptyState title="Nothing matches" message="Try another name or genre." />
          ) : view === 'grid' ? (
            <div className={posterGridClass}>
              {shown.map((m) => (
                <MovieCard key={m.id} movie={m} />
              ))}
            </div>
          ) : (
            <MovieList movies={shown} />
          )}
        </>
      )}
    </div>
  );
}
