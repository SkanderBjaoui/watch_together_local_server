'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMemo, useRef } from 'react';
import { ArrowLeft } from 'lucide-react';
import type { MovieDto, SubtitleDto } from '@wt/shared';
import { VideoPlayer, type PlayerController } from '@/components/player/VideoPlayer';
import { buttonClass } from '@/components/ui/Button';
import { ErrorState, Spinner } from '@/components/ui/States';
import { useApi } from '@/hooks/useApi';

export default function WatchPage() {
  const { movieId } = useParams<{ movieId: string }>();
  const movie = useApi<MovieDto>(`/api/movies/${movieId}`);
  const subtitles = useApi<SubtitleDto[]>(`/api/movies/${movieId}/subtitles`);
  const videoRef = useRef<HTMLVideoElement>(null);

  // Watching alone: the user's actions apply straight to their own video.
  const controller = useMemo<PlayerController>(
    () => ({
      onPlay: () => void videoRef.current?.play().catch(() => {}),
      onPause: () => videoRef.current?.pause(),
      onSeek: (position) => {
        if (videoRef.current) videoRef.current.currentTime = position;
      },
      canSeek: true,
      rateLocked: false,
    }),
    [],
  );

  const error = movie.error ?? subtitles.error;
  if (error) return <ErrorState message={error} onRetry={() => void Promise.all([movie.reload(), subtitles.reload()])} />;
  if (!movie.data || !subtitles.data) return <Spinner />;

  return (
    <div className="space-y-4">
      <Link href={`/movies/${movieId}`} className={buttonClass('ghost', '-ml-4')}>
        <ArrowLeft className="size-4" /> Back
      </Link>
      {/* If the file is replaced while open, the old one fails, the details reload and the player restarts. */}
      <VideoPlayer
        key={movie.data.version}
        movie={movie.data}
        subtitles={subtitles.data}
        controller={controller}
        videoRef={videoRef}
        resume
        onFailure={() => void movie.reload()}
      />
      <h1 dir="auto" className="text-2xl font-bold">
        {movie.data.displayName}
      </h1>
    </div>
  );
}
