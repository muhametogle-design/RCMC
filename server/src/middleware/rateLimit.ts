import type { NextFunction, Request, Response } from 'express';
import { config } from '../config.js';

interface Bucket {
  count: number;
  resetAt: number;
}

export interface RateLimiterOptions {
  limit: number;
  windowMs: number;
  /** Optional key extractor; defaults to authenticated user id, else session token, else IP. */
  keyGenerator?: (req: Request) => string;
}

export interface RateLimiter {
  middleware: (req: Request, res: Response, next: NextFunction) => void;
  /** Test/maintenance helper. */
  reset: () => void;
  size: () => number;
}

/**
 * In-process fixed-window rate limiter applied globally to the API.
 *
 * Keyed by authenticated user id first (so one noisy staff account cannot exhaust the budget
 * of a shared NAT address), then by session cookie, then by client IP. Responses include
 * standard RateLimit headers and Retry-After so clients can back off correctly.
 *
 * LIMITATION: per-instance state only. A multi-instance deployment must put a shared store
 * (Redis/Postgres advisory counters) behind the same interface; see docs/security-audit.md.
 */
export function createRateLimiter(options: RateLimiterOptions): RateLimiter {
  const buckets = new Map<string, Bucket>();
  const limit = Math.max(1, options.limit);
  const windowMs = Math.max(1000, options.windowMs);

  const keyFor = (req: Request): string => {
    if (options.keyGenerator) return options.keyGenerator(req);
    if (req.user?.id) return `user:${req.user.id}`;
    const cookie = req.cookies?.[config.sessionCookieName] as string | undefined;
    if (cookie) return `session:${cookie.slice(-24)}`;
    return `ip:${req.ip ?? 'unknown'}`;
  };

  const cleanup = (now: number) => {
    if (buckets.size < 5000) return;
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
  };

  return {
    middleware: (req, res, next) => {
      const now = Date.now();
      cleanup(now);
      const key = keyFor(req);
      const bucket = buckets.get(key);
      if (!bucket || bucket.resetAt <= now) {
        buckets.set(key, { count: 1, resetAt: now + windowMs });
        res.setHeader('RateLimit-Limit', String(limit));
        res.setHeader('RateLimit-Remaining', String(limit - 1));
        next();
        return;
      }
      bucket.count += 1;
      const remaining = Math.max(0, limit - bucket.count);
      res.setHeader('RateLimit-Limit', String(limit));
      res.setHeader('RateLimit-Remaining', String(remaining));
      if (bucket.count > limit) {
        const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
        res.setHeader('Retry-After', String(retryAfter));
        res.status(429).json({
          error: 'RATE_LIMITED',
          message: 'Too many requests. Please slow down and retry later.',
          retryAfterSeconds: retryAfter,
        });
        return;
      }
      next();
    },
    reset: () => buckets.clear(),
    size: () => buckets.size,
  };
}

export const globalRateLimiter = createRateLimiter({ limit: config.rateLimit.perMinute, windowMs: 60_000 });
