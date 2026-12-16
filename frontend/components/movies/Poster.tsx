import type { MovieDto } from '@wt/shared';

export function Poster({ movie, className = '' }: { movie: MovieDto; className?: string }) {
  return (
    <div className={`relative aspect-[2/3] overflow-hidden rounded-xl bg-raised ${className}`}>
      {movie.hasPoster ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/media/posters/${movie.id}?v=${movie.fileSize}`}
          alt=""
          loading="lazy"
          className="size-full object-cover"
        />
      ) : (
        <span dir="auto" className="grid size-full place-items-center p-3 text-center font-display text-lg font-semibold text-muted">
          {movie.displayName}
        </span>
      )}
    </div>
  );
}

const notes: Partial<Record<MovieDto['playback'], string>> = {
  preparing: 'Preparing',
  needs_convert: 'Needs converting',
  failed: 'Preparation failed',
};

export function PlaybackBadge({ movie }: { movie: MovieDto }) {
  const note = notes[movie.playback];
  if (!note) return null;
  return (
    <span className="rounded-md bg-night/85 px-2 py-1 text-xs font-medium text-beam ring-1 ring-line">
      {note}
      {movie.playback === 'preparing' && movie.prepareProgress > 0 && ` ${movie.prepareProgress}%`}
    </span>
  );
}
