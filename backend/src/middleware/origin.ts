import type { IncomingHttpHeaders } from 'node:http';
import type { RequestHandler } from 'express';
import { HttpError } from './errors';

/** True when the request carries no Origin, or one that matches the host it was sent to. */
export function sameOrigin(headers: IncomingHttpHeaders): boolean {
  if (!headers.origin) return true;
  try {
    return new URL(headers.origin).host === headers.host;
  } catch {
    return false;
  }
}

export const checkOrigin: RequestHandler = (req, _res, next) => {
  const reads = req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS';
  if (!reads && !sameOrigin(req.headers)) throw new HttpError(403, 'Request from another site refused');
  next();
};
