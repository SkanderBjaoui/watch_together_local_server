import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';

/** An error whose message is safe to show to the client. */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof HttpError) return void res.status(err.status).json({ error: err.message, ...err.extra });
  if (err instanceof ZodError) {
    const issue = err.issues[0];
    return void res.status(400).json({ error: `${issue.path.join('.') || 'input'}: ${issue.message}` });
  }
  const status = (err as { status?: number }).status;
  if (status && status < 500) return void res.status(status).json({ error: 'Bad request' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong' });
};
