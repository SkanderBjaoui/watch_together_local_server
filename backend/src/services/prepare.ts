import { spawn, type ChildProcess } from 'node:child_process';
import { readdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import type { Db } from '../db';
import type { Movie } from '../generated/prisma/client';
import { getStorageRoot, resolveInStorage } from '../storage/paths';
import { freeBytes } from '../storage/space';
import { FORMAT_WHITELIST, probe, type ProbeResult } from './probe';

export type PrepareMode = 'remux' | 'full' | 'small';
export type Encoder = 'h264_nvenc' | 'libx264';

const MARGIN_BYTES = 512 * 1024 ** 2;
const NO_SPACE = 'Not enough free space to prepare this film. Free some space, then try again.';

export function buildArgs(input: string, output: string, p: ProbeResult, mode: PrepareMode, encoder: Encoder): string[] {
  const audio = p.audioTracks.find((t) => t.isDefault) ?? p.audioTracks[0];
  const quality = encoder === 'h264_nvenc' ? ['-preset', 'p5', '-rc', 'vbr'] : ['-preset', 'medium'];
  const video =
    mode === 'remux'
      ? ['-c:v', 'copy']
      : mode === 'full'
        ? ['-c:v', encoder, ...quality, ...(encoder === 'h264_nvenc' ? ['-cq', '20', '-b:v', '0'] : ['-crf', '20']), '-pix_fmt', 'yuv420p']
        : ['-c:v', encoder, ...quality, '-b:v', '4500k', '-maxrate', '5000k', '-bufsize', '10000k', '-vf', "scale='min(1920,iw)':-2", '-pix_fmt', 'yuv420p'];
  const sound = !audio
    ? []
    : mode === 'remux' && audio.codec === 'aac'
      ? ['-c:a', 'copy']
      : ['-c:a', 'aac', '-b:a', mode === 'small' ? '160k' : '192k'];

  return [
    '-y', '-v', 'error', '-nostats', '-progress', 'pipe:1',
    '-format_whitelist', FORMAT_WHITELIST, '-i', input,
    // Capital V skips cover art, which FFmpeg also counts as video.
    '-map', '0:V:0', ...(audio ? ['-map', `0:${audio.index}`] : []),
    ...video, ...sound,
    '-sn', '-dn', '-movflags', '+faststart', '-f', 'mp4', output,
  ];
}

const OUR_PART = /^[a-z0-9]{20,}\.prepared(-\d+)?\.mp4\.part$/;

class NoSpace extends Error {}
class Cancelled extends Error {}

export function prepareQueue(db: Db, freeSpace: (dir: string) => Promise<number> = freeBytes) {
  let tail: Promise<unknown> = Promise.resolve();
  let running: { movieId: string; child?: ChildProcess; done: Promise<void> } | undefined;
  const cancelled = new Set<string>();
  let fileChanged: (movie: Movie) => void = () => {};

  function ffmpeg(args: string[], onTime: (seconds: number) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const child = spawn('ffmpeg', args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      if (running) running.child = child;
      let errors = '';
      child.stdout.on('data', (chunk) => {
        const match = String(chunk).match(/out_time_us=(\d+)/g)?.at(-1);
        if (match) onTime(Number(match.split('=')[1]) / 1_000_000);
      });
      child.stderr.on('data', (chunk) => (errors = (errors + chunk).slice(-4000)));
      child.on('error', reject);
      child.on('close', (code) => {
        if (code === 0) resolve();
        else reject(/No space left/i.test(errors) ? new NoSpace() : new Error(errors.trim() || `ffmpeg exited with ${code}`));
      });
    });
  }

  async function run(movieId: string, mode: PrepareMode): Promise<void> {
    const movie = await db.movie.findUnique({ where: { id: movieId } });
    if (!movie || cancelled.has(movieId)) return;
    const root = await getStorageRoot(db);
    const source = resolveInStorage(root, movie.storagePath);
    // A new name each time, so an open player never gets bytes from a different film file.
    const relative = `Movies/${movie.id}.prepared${movie.fileVersion ? `-${movie.fileVersion}` : ''}.mp4`;
    const output = resolveInStorage(root, relative);
    const part = `${output}.part`;

    try {
      const info = await probe(source);
      const needed =
        mode === 'small' ? info.duration * (5_200_000 / 8) : Number(movie.fileSize) * (mode === 'full' ? 1.5 : 1);
      if ((await freeSpace(path.dirname(output))) < needed + MARGIN_BYTES) throw new NoSpace();

      let shown = 0;
      const progress = (seconds: number) => {
        const percent = Math.min(99, Math.floor((seconds / info.duration) * 100));
        if (percent <= shown) return;
        shown = percent;
        void db.movie.updateMany({ where: { id: movieId, playback: 'preparing' }, data: { prepareProgress: percent } }).catch(() => {});
      };
      const attempt = async (encoder: Encoder) => {
        if (cancelled.has(movieId)) throw new Cancelled();
        await ffmpeg(buildArgs(source, part, info, mode, encoder), progress);
      };
      if (mode === 'remux') await attempt('libx264');
      else {
        // The graphics card is much faster; fall back to the processor if it refuses.
        await attempt('h264_nvenc').catch((error) => {
          if (error instanceof NoSpace || cancelled.has(movieId)) throw error;
          return attempt('libx264');
        });
      }
      if (cancelled.has(movieId)) throw new Cancelled();
      await rename(part, output);
      const updated = await db.movie.update({
        where: { id: movieId },
        data: {
          playback: 'ready',
          preparedPath: relative,
          prepareProgress: 100,
          playbackError: null,
          previousPlayback: null,
          fileVersion: { increment: 1 },
        },
      });
      fileChanged(updated);
      if (movie.preparedPath && movie.preparedPath !== relative) {
        await rm(resolveInStorage(root, movie.preparedPath), { force: true, maxRetries: 5 }).catch(() => {});
      }
    } catch (error) {
      await rm(part, { force: true, maxRetries: 5 });
      if (cancelled.has(movieId) || error instanceof Cancelled) return;
      if (!(error instanceof NoSpace)) console.error(`Preparing ${movie.displayName} failed:`, (error as Error).message);
      await db.movie.updateMany({
        where: { id: movieId },
        data: {
          // Whatever played before the attempt still plays.
          playback: movie.preparedPath ? 'ready' : movie.previousPlayback === 'direct' ? 'direct' : 'failed',
          previousPlayback: null,
          playbackError: error instanceof NoSpace ? NO_SPACE : 'This film could not be converted.',
          prepareProgress: 0,
        },
      });
    }
  }

  return {
    /** Marks the film as preparing and queues the job. Jobs run one at a time. */
    enqueue(movieId: string, mode: PrepareMode): Promise<void> {
      cancelled.delete(movieId);
      const marked = db.movie.findUnique({ where: { id: movieId }, select: { playback: true } }).then(async (movie) => {
        await db.movie.updateMany({
          where: { id: movieId },
          data: {
            playback: 'preparing',
            playbackError: null,
            prepareProgress: 0,
            // An upload arrives already marked as preparing: it had nothing that played.
            ...(movie && movie.playback !== 'preparing' ? { previousPlayback: movie.playback } : {}),
          },
        });
      });
      tail = tail
        .then(() => marked)
        .then(() => {
          const done = run(movieId, mode);
          running = { movieId, done };
          return done.finally(() => (running = undefined));
        })
        .catch((error) => console.error('Preparation queue:', error));
      return marked;
    },

    /** Stops any work on a film so that its files can be removed. */
    async cancel(movieId: string): Promise<void> {
      cancelled.add(movieId);
      if (running?.movieId !== movieId) return;
      running.child?.kill();
      await running.done.catch(() => {});
    },

    /** Told when the file served for a film has changed. */
    onFileChanged(listener: (movie: Movie) => void) {
      fileChanged = listener;
    },

    async idle(): Promise<void> {
      await tail;
    },
  };
}

export type PrepareQueue = ReturnType<typeof prepareQueue>;

/** After a restart nothing is running, so anything still marked as preparing never finished. */
export async function recoverPreparations(db: Db): Promise<void> {
  const root = await getStorageRoot(db);
  const folder = resolveInStorage(root, 'Movies');
  for (const name of await readdir(folder).catch(() => [] as string[])) {
    // Only our own half-written copies: the folder may hold other people's files.
    if (OUR_PART.test(name)) await rm(path.join(folder, name), { force: true });
  }
  await db.movie.updateMany({ where: { playback: 'preparing', preparedPath: { not: null } }, data: { playback: 'ready' } });
  await db.movie.updateMany({
    where: { playback: 'preparing', previousPlayback: 'direct' },
    data: { playback: 'direct', playbackError: 'Preparation was interrupted. Try again.', prepareProgress: 0 },
  });
  await db.movie.updateMany({
    where: { playback: 'preparing' },
    data: { playback: 'failed', playbackError: 'Preparation was interrupted. Try again.', prepareProgress: 0 },
  });
}
