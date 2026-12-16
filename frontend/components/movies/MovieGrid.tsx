import Link from 'next/link';
import type { MovieDto } from '@wt/shared';
import { formatBytes, formatDuration } from '@/services/format';
import { PlaybackBadge, Poster } from './Poster';

export const posterGridClass = 'grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6';

export function MovieCard({ movie, href = `/movies/${movie.id}`, progress }: { movie: MovieDto; href?: string; progress?: number }) {
  return (
    <Link href={href} className="group block min-w-0">
      <div className="relative transition duration-200 group-hover:-translate-y-1">
        <Poster movie={movie} className="ring-1 ring-line group-hover:ring-beam" />
        <div className="absolute top-2 left-2">
          <PlaybackBadge movie={movie} />
        </div>
        {progress !== undefined && (
          <div className="absolute inset-x-2 bottom-2 h-1 overflow-hidden rounded-full bg-black/70">
            <div className="h-full bg-beam" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
        )}
      </div>
      <p dir="auto" className="mt-2 truncate text-sm font-semibold">
        {movie.displayName}
      </p>
      <p className="text-xs text-muted">
        {movie.releaseYear ? `${movie.releaseYear}, ` : ''}
        {formatDuration(movie.duration)}
      </p>
    </Link>
  );
}

export function MovieList({ movies }: { movies: MovieDto[] }) {
  return (
    <ul className="divide-y divide-line rounded-2xl bg-surface">
      {movies.map((movie) => (
        <li key={movie.id}>
          <Link href={`/movies/${movie.id}`} className="flex items-center gap-4 p-3 hover:bg-raised">
            <Poster movie={movie} className="w-12 shrink-0 text-[0px]" />
            <div className="min-w-0 flex-1">
              <p dir="auto" className="truncate font-semibold">
                {movie.displayName}
              </p>
              <p className="text-sm text-muted">
                {[movie.releaseYear, movie.genre, formatDuration(movie.duration)].filter(Boolean).join(', ')}
              </p>
            </div>
            <PlaybackBadge movie={movie} />
            <span className="hidden w-20 text-right text-sm text-muted sm:block">{formatBytes(movie.fileSize)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
