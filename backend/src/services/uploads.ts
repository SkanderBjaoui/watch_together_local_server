import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { rename, rm, stat, truncate } from 'node:fs/promises';
import path from 'node:path';
import { Transform, type Readable, type Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import { VIDEO_EXTENSIONS, type MovieDto, type UploadDto } from '@wt/shared';
import type { Db } from '../db';
import type { UploadSession } from '../generated/prisma/client';
import { HttpError } from '../middleware/errors';
import { videoMime } from '../routes/media';
import { ensureStorageFolders, getStorageRoot, resolveInStorage, storedName } from '../storage/paths';
import { freeBytes } from '../storage/space';
import { extractPoster, metadataSchema, toMovieDto } from './movies';
import { decidePlayback, probe, type ProbeResult } from './probe';

export const CHUNK_SIZE = 10 * 1024 * 1024;
const SPARE_BYTES = 1024 ** 3;

export type OpenWriter = (file: string) => Writable;
const appendTo: OpenWriter = (file) => createWriteStream(file, { flags: 'a' });

export const createSchema = z.object({
  filename: z.string().min(1).max(255),
  size: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  lastModified: z.number().int().nonnegative(),
  metadata: metadataSchema,
});

type Listener = (movie: { id: string; playback: string }) => void;

export function uploadService(db: Db, openWriter: OpenWriter = appendTo) {
  const busy = new Set<string>();
  const listeners: Listener[] = [];

  const tempFile = async (session: UploadSession) => resolveInStorage(await getStorageRoot(db), session.tempPath);
  const sizeOf = async (file: string) => (await stat(file).catch(() => null))?.size ?? 0;

  async function own(userId: string, id: string): Promise<UploadSession> {
    const session = await db.uploadSession.findUnique({ where: { id } });
    if (!session || session.userId !== userId) throw new HttpError(404, 'Upload not found');
    return session;
  }

  async function exclusive<T>(id: string, work: () => Promise<T>): Promise<T> {
    if (busy.has(id)) throw new HttpError(409, 'That upload is busy. Try again in a moment.');
    busy.add(id);
    try {
      return await work();
    } finally {
      busy.delete(id);
    }
  }

  async function discard(session: UploadSession): Promise<void> {
    await rm(await tempFile(session), { force: true, maxRetries: 3 });
    await db.uploadSession.deleteMany({ where: { id: session.id } });
  }

  return {
    onMovieAdded(listener: Listener) {
      listeners.push(listener);
    },

    async create(userId: string, input: z.infer<typeof createSchema>) {
      const filename = path.win32.basename(input.filename);
      if (!VIDEO_EXTENSIONS.includes(path.extname(filename).toLowerCase())) {
        throw new HttpError(415, `Only video files can be uploaded (${VIDEO_EXTENSIONS.join(' ')})`);
      }
      const metadata = JSON.stringify(input.metadata);
      const existing = await db.uploadSession.findFirst({
        where: { userId, filename, size: BigInt(input.size), lastModified: BigInt(input.lastModified) },
      });
      if (existing) {
        await db.uploadSession.update({ where: { id: existing.id }, data: { metadata } });
        return { uploadId: existing.id, chunkSize: CHUNK_SIZE, received: await sizeOf(await tempFile(existing)) };
      }

      const root = await getStorageRoot(db);
      await ensureStorageFolders(root);
      if ((await freeBytes(root)) < input.size + SPARE_BYTES) {
        throw new HttpError(507, 'Not enough free space on the drive for this file');
      }
      const id = randomUUID().replaceAll('-', '');
      await db.uploadSession.create({
        data: {
          id,
          userId,
          filename,
          size: BigInt(input.size),
          lastModified: BigInt(input.lastModified),
          metadata,
          tempPath: `Temp/${id}.part`,
        },
      });
      return { uploadId: id, chunkSize: CHUNK_SIZE, received: 0 };
    },

    async list(userId: string): Promise<UploadDto[]> {
      const sessions = await db.uploadSession.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } });
      return Promise.all(
        sessions.map(async (s) => ({
          uploadId: s.id,
          filename: s.filename,
          size: Number(s.size),
          received: await sizeOf(await tempFile(s)),
          displayName: (JSON.parse(s.metadata) as { displayName: string }).displayName,
        })),
      );
    },

    async writeChunk(userId: string, id: string, offset: number, body: Readable): Promise<number> {
      const session = await own(userId, id);
      return exclusive(id, async () => {
        const file = await tempFile(session);
        const received = await sizeOf(file);
        if (offset !== received) throw new HttpError(409, 'Upload is at a different position', { received });

        const room = Number(session.size) - offset;
        let written = 0;
        const limit = new Transform({
          transform(chunk: Buffer, _encoding, done) {
            written += chunk.length;
            if (written > room) done(new HttpError(400, 'More data than the file size announced'));
            else done(null, chunk);
          },
        });
        try {
          await pipeline(body, limit, openWriter(file));
        } catch (error) {
          // Forget the half chunk so the next attempt starts from a known offset.
          await truncate(file, offset).catch(() => {});
          if ((error as NodeJS.ErrnoException).code === 'ENOSPC') {
            throw new HttpError(507, 'The disk is full. Free some space, then resume.', { received: offset });
          }
          throw error;
        }
        await db.uploadSession.update({ where: { id }, data: { updatedAt: new Date() } });
        return sizeOf(file);
      });
    },

    async complete(userId: string, id: string): Promise<MovieDto> {
      const session = await own(userId, id);
      return exclusive(id, async () => {
        const root = await getStorageRoot(db);
        const temp = await tempFile(session);
        const received = await sizeOf(temp);
        if (received !== Number(session.size)) throw new HttpError(409, 'The file is not fully uploaded', { received });

        const info = await probe(temp);
        if (!info.videoCodec || info.duration <= 0) {
          await discard(session);
          throw new HttpError(415, 'That file does not contain a video this app can read');
        }

        const metadata = metadataSchema.parse(JSON.parse(session.metadata));
        const movieId = randomUUID().replaceAll('-', '');
        const ext = path.extname(session.filename).toLowerCase();
        const storagePath = `Movies/${storedName(movieId, ext)}`;
        const posterPath = `Posters/${movieId}.jpg`;
        await ensureStorageFolders(root);
        await rename(temp, resolveInStorage(root, storagePath));
        const hasPoster = await extractPoster(
          resolveInStorage(root, storagePath),
          resolveInStorage(root, posterPath),
          info.duration,
        );

        const movie = await db.movie.create({
          data: {
            id: movieId,
            ...metadata,
            originalFilename: session.filename,
            storagePath,
            posterPath: hasPoster ? posterPath : null,
            duration: info.duration,
            fileSize: session.size,
            mimeType: videoMime(storagePath),
            videoCodec: info.videoCodec,
            audioCodec: info.audioCodec,
            pixelFormat: info.pixelFormat,
            uploadedById: userId,
            ...playbackFor(info, ext),
          },
        });
        await db.uploadSession.delete({ where: { id } });
        for (const listener of listeners) listener(movie);
        return toMovieDto(movie);
      });
    },

    async cancel(userId: string, id: string): Promise<void> {
      const session = await own(userId, id);
      await exclusive(id, () => discard(session));
    },
  };
}

export type UploadService = ReturnType<typeof uploadService>;

export function playbackFor(info: ProbeResult, ext: string): { playback: string; playbackError: string | null } {
  const decision = decidePlayback(info, ext);
  if (decision === 'direct') return { playback: 'direct', playbackError: null };
  if (decision === 'remux') return { playback: 'preparing', playbackError: null };
  const tenBit = info.videoCodec === 'h264' ? ' (10-bit)' : '';
  return {
    playback: 'needs_convert',
    playbackError: `The video codec ${info.videoCodec}${tenBit} may not play in browsers. Convert it to watch.`,
  };
}

export async function cleanupStaleUploads(db: Db, olderThanDays = 7): Promise<void> {
  const root = await getStorageRoot(db);
  const stale = await db.uploadSession.findMany({
    where: { updatedAt: { lt: new Date(Date.now() - olderThanDays * 86_400_000) } },
  });
  for (const session of stale) {
    await rm(resolveInStorage(root, session.tempPath), { force: true });
    await db.uploadSession.deleteMany({ where: { id: session.id } });
  }
}
