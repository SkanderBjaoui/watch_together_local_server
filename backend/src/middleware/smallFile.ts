import multer from 'multer';
import type { RequestHandler } from 'express';
import { HttpError } from './errors';

/** Reads one small file from a multipart field called "file" into memory. */
export function smallFile(maxBytes: number): RequestHandler {
  const single = multer({
    storage: multer.memoryStorage(),
    // Without this, non-Latin filenames arrive garbled.
    defParamCharset: 'utf8',
    limits: { fileSize: maxBytes, files: 1, fields: 10 } }).single('file');
  return (req, res, next) =>
    single(req, res, (error: unknown) => {
      if (!error) return next();
      const tooBig = error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE';
      next(new HttpError(tooBig ? 413 : 400, tooBig ? `That file is larger than ${maxBytes / 1024 / 1024} MB` : 'Upload failed'));
    });
}
