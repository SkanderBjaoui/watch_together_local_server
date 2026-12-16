import { execFile } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { promisify } from 'node:util';
import { z } from 'zod';
import type { MovieDto, Playback } from '@wt/shared';
import type { Db } from '../db';
import type { Movie } from '../generated/prisma/client';
import { getStorageRoot, resolveInStorage } from '../storage/paths';
import { FORMAT_WHITELIST } from './probe';

const run = promisify(execFile);

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullish();

export const metadataSchema = z.object({
  displayName: z.string().trim().min(1, 'give the film a name').max(200),
  description: optionalText(2000),
  releaseYear: z.coerce.number().int().min(1870).max(2100).nullish(),
  genre: optionalText(60),
});

const plays = (playback: string | null) => playback === 'direct' || playback === 'ready';

/** A film being copied keeps playing from the file it already had. */
export const isPlayable = (movie: { playback: string; previousPlayback: string | null }) =>
  plays(movie.playback) || (movie.playback === 'preparing' && plays(movie.previousPlayback));

export const toMovieDto = (m: Movie): MovieDto => ({
  id: m.id,
  displayName: m.displayName,
  originalFilename: m.originalFilename,
  description: m.description,
  releaseYear: m.releaseYear,
  genre: m.genre,
  duration: m.duration,
  fileSize: Number(m.fileSize),
  mimeType: m.mimeType,
  videoCodec: m.videoCodec,
  audioCodec: m.audioCodec,
  playback: m.playback as Playback,
  playable: isPlayable(m),
  version: m.fileVersion,
  playbackError: m.playbackError,
  prepareProgress: m.prepareProgress,
  hasPoster: Boolean(m.posterPath),
  hasPreparedCopy: Boolean(m.preparedPath),
  uploadedById: m.uploadedById,
  createdAt: m.createdAt.toISOString(),
});

/** Grabs a frame a tenth of the way in. A film without a poster is still fine. */
export async function extractPoster(video: string, out: string, duration: number): Promise<boolean> {
  try {
    await run(
      'ffmpeg',
      ['-y', '-v', 'error', '-ss', String(duration * 0.1), '-format_whitelist', FORMAT_WHITELIST, '-i', video, '-frames:v', '1', '-vf', "scale='min(600,iw)':-2", out],
      { windowsHide: true, timeout: 60_000 },
    );
    return true;
  } catch {
    return false;
  }
}

export const SUBTITLE_EXTENSIONS = ['.srt', '.vtt', '.ass', '.ssa'];

export async function removeSubtitleFiles(root: string, subtitleId: string): Promise<void> {
  for (const ext of SUBTITLE_EXTENSIONS) {
    await rm(resolveInStorage(root, `Subtitles/${subtitleId}${ext}`), { force: true });
  }
}

export async function deleteMovie(db: Db, movie: Movie): Promise<void> {
  const root = await getStorageRoot(db);
  const subtitles = await db.subtitle.findMany({ where: { movieId: movie.id }, select: { id: true } });
  await db.movie.delete({ where: { id: movie.id } });
  for (const file of [movie.storagePath, movie.preparedPath, movie.posterPath]) {
    if (file) await rm(resolveInStorage(root, file), { force: true, maxRetries: 3 });
  }
  for (const subtitle of subtitles) await removeSubtitleFiles(root, subtitle.id);
}
