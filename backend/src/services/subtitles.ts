import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { detect } from 'chardet';
import iconv from 'iconv-lite';
import { z } from 'zod';
import type { SubtitleDto } from '@wt/shared';
import type { Db } from '../db';
import type { Subtitle } from '../generated/prisma/client';
import { HttpError } from '../middleware/errors';
import { ensureStorageFolders, getStorageRoot, resolveInStorage } from '../storage/paths';
import { removeSubtitleFiles, SUBTITLE_EXTENSIONS } from './movies';

export const subtitleFields = z.object({
  displayName: z.string().trim().min(1, 'give the subtitle a name').max(80),
  language: z
    .string()
    .trim()
    .max(20)
    .transform((v) => v || null)
    .nullish(),
});

const ARABIC = /[\u0600-\u06FF]/g;

/** True when most letters come out Arabic, ignoring tags, timings and punctuation. */
function looksArabic(data: Buffer): boolean {
  const text = iconv.decode(data, 'windows-1256').replace(/<[^>]*>|\{[^}]*\}/g, '');
  const arabic = text.match(ARABIC)?.length ?? 0;
  const latin = text.match(/[a-z]/gi)?.length ?? 0;
  return arabic > 0 && arabic > latin;
}

export function decodeSubtitle(data: Buffer, language?: string | null): string {
  if (data[0] === 0xff && data[1] === 0xfe) return iconv.decode(data.subarray(2), 'utf-16le');
  if (data[0] === 0xfe && data[1] === 0xff) return iconv.decode(data.subarray(2), 'utf-16be');
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    // Not UTF-8: an older regional encoding.
  }
  const lang = language?.toLowerCase() ?? '';
  if (lang.startsWith('ar')) return iconv.decode(data, 'windows-1256');
  if (lang.startsWith('fr') || lang.startsWith('en')) return iconv.decode(data, 'windows-1252');
  if (looksArabic(data)) return iconv.decode(data, 'windows-1256');
  const guess = detect(data);
  const usable = guess && guess !== 'ISO-8859-1' && iconv.encodingExists(guess);
  return iconv.decode(data, usable ? guess : 'windows-1252');
}

const TIME = /(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[,.](\d{1,3})/;
const TIMING = new RegExp(`${TIME.source}\\s*-->\\s*${TIME.source}`);

const clock = (h = '0', m: string, s: string, ms: string) => `${h.padStart(2, '0')}:${m.padStart(2, '0')}:${s}.${ms.padEnd(3, '0')}`;

/** Escapes text for VTT while keeping the three tags every player understands. */
const cueText = (line: string) =>
  line
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/<\/?font[^>]*>/gi, '')
    .replace(/&(?!(amp|lt|gt|nbsp|lrm|rlm);)/g, '&amp;')
    .replace(/<(?!\/?[ibu]>)/g, '&lt;');

export function srtToVtt(text: string): string {
  const cues: string[] = [];
  let cue: string[] | null = null;
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const flush = () => {
    if (cue) cues.push(cue.join('\n'));
    cue = null;
  };
  lines.forEach((line, i) => {
    const timing = line.match(TIMING);
    if (timing) {
      flush();
      const [, h1, m1, s1, f1, h2, m2, s2, f2] = timing;
      const number = /^\s*\d+\s*$/.test(lines[i - 1] ?? '') ? [lines[i - 1].trim()] : [];
      cue = [...number, `${clock(h1, m1, s1, f1)} --> ${clock(h2, m2, s2, f2)}`];
    } else if (!line.trim()) {
      flush();
    } else if (cue) {
      const cleaned = cueText(line);
      if (cleaned.trim()) cue.push(cleaned);
    }
  });
  flush();
  return `WEBVTT\n\n${cues.join('\n\n')}\n`;
}

/** The text in the form it will be served, or null when it is not that kind of subtitle. */
function convert(ext: string, text: string): string | null {
  if (text.includes('\0')) return null;
  if (ext === '.srt') return TIMING.test(text) ? srtToVtt(text) : null;
  if (ext === '.vtt') return /^WEBVTT(\s|$)/.test(text) ? text : null;
  return /\[Events\]/i.test(text) && /^Dialogue:/m.test(text) ? text : null;
}

export const toSubtitleDto = (s: Subtitle): SubtitleDto => ({
  id: s.id,
  movieId: s.movieId,
  displayName: s.displayName,
  language: s.language,
  format: s.format === 'ass' || s.format === 'ssa' ? 'ass' : 'vtt',
  originalFilename: s.originalFilename,
  uploadedById: s.uploadedById,
});

export async function addSubtitle(
  db: Db,
  userId: string,
  movieId: string,
  file: { originalname: string; buffer: Buffer },
  fields: z.infer<typeof subtitleFields>,
): Promise<Subtitle> {
  if (!(await db.movie.findUnique({ where: { id: movieId } }))) throw new HttpError(404, 'Film not found');
  const filename = path.win32.basename(file.originalname);
  const ext = path.extname(filename).toLowerCase();
  if (!SUBTITLE_EXTENSIONS.includes(ext)) throw new HttpError(415, 'Subtitles must be .srt, .vtt, .ass or .ssa');
  const served = convert(ext, decodeSubtitle(file.buffer, fields.language));
  if (served === null) throw new HttpError(415, `That file does not read as ${ext.slice(1).toUpperCase()} subtitles`);

  const id = randomUUID().replaceAll('-', '');
  const root = await getStorageRoot(db);
  await ensureStorageFolders(root);
  const storagePath = `Subtitles/${id}${ext === '.srt' ? '.vtt' : ext}`;
  if (ext === '.srt') await writeFile(resolveInStorage(root, `Subtitles/${id}.srt`), file.buffer);
  await writeFile(resolveInStorage(root, storagePath), served, 'utf8');

  try {
    return await db.subtitle.create({
      data: {
        id,
        movieId,
        displayName: fields.displayName,
        language: fields.language ?? null,
        originalFilename: filename,
        storagePath,
        format: ext.slice(1),
        uploadedById: userId,
      },
    });
  } catch (error) {
    await removeSubtitleFiles(root, id);
    throw error;
  }
}
