import { ApiError } from '../utils/errors.js';

const registry = new Set();

function pruneExpired(store, now) {
  for (const [key, entry] of store) {
    if (entry.resetAt <= now) store.delete(key);
  }
}

/**
 * Small in-memory fixed-window rate limiter. It is intentionally dependency
 * free and sufficient for a single API instance. For horizontal scaling,
 * replace the Map with a shared store (Redis) so limits apply across nodes.
 */
export function createRateLimiter({
  windowMs,
  max,
  keyPrefix = 'rl',
  keyGenerator = req => req.ip,
  message = 'Too many requests. Please try again later.'
}) {
  const store = new Map();

  function middleware(req, res, next) {
    const now = Date.now();
    const key = `${keyPrefix}:${keyGenerator(req) ?? 'unknown'}`;

    if (store.size > 5000) pruneExpired(store, now);

    let entry = store.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      store.set(key, entry);
    }
    entry.count += 1;

    const remaining = Math.max(0, max - entry.count);
    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(entry.resetAt / 1000)));

    if (entry.count > max) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((entry.resetAt - now) / 1000))));
      return next(
        new ApiError(429, message, {
          code: 'RATE_LIMITED',
          details: [{ retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) }]
        })
      );
    }

    return next();
  }

  middleware.store = store;
  middleware.reset = () => store.clear();
  registry.add(middleware);
  return middleware;
}

/** Test helper: clears every limiter that was created in this process. */
export function resetRateLimiters() {
  for (const limiter of registry) limiter.reset();
}
