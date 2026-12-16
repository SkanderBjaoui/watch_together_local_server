import type { Request } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';

/** Counts per client address plus whatever `key` adds. Each call has its own counters. */
export function limiter(options: {
  limit: number;
  windowMs: number;
  key?: (req: Request) => string;
  onlyFailures?: boolean;
}) {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,
    skipSuccessfulRequests: options.onlyFailures ?? false,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => `${ipKeyGenerator(req.ip ?? '')}|${options.key?.(req) ?? ''}`,
    message: { error: 'Too many attempts. Wait a while and try again.' },
  });
}
