import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import type { Request, Response } from 'express';
import { HttpError } from '../middleware/errors';
import { parseRange } from './range';

/** Streams a file from disk, honouring byte ranges so players can seek. */
export async function sendFile(req: Request, res: Response, absolutePath: string, mime: string): Promise<void> {
  const info = await stat(absolutePath).catch(() => null);
  if (!info?.isFile()) throw new HttpError(404, 'File not found');

  const range = parseRange(req.headers.range, info.size);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'private, max-age=0, must-revalidate');
  res.setHeader('Last-Modified', info.mtime.toUTCString());
  if (range.kind === 'invalid') {
    res.setHeader('Content-Range', `bytes */${info.size}`);
    return void res.status(416).end();
  }

  const partial = range.kind === 'partial';
  const start = partial ? range.start : 0;
  const end = partial ? range.end : info.size - 1;
  res.status(partial ? 206 : 200);
  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Length', info.size === 0 ? 0 : end - start + 1);
  if (partial) res.setHeader('Content-Range', `bytes ${start}-${end}/${info.size}`);
  if (req.method === 'HEAD' || info.size === 0) return void res.end();

  try {
    await pipeline(createReadStream(absolutePath, { start, end }), res);
  } catch (error) {
    // Players drop connections constantly while seeking. That is not a fault.
    if ((error as NodeJS.ErrnoException).code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error(error);
  }
}
