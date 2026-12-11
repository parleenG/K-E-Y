export function createRedisRateLimiter({ credentialBroker, scope, limit, windowMs, keyGenerator } = {}) {
  if (!credentialBroker || typeof credentialBroker.consumeRateLimit !== 'function') {
    throw new TypeError('A shared credential broker with consumeRateLimit() is required.');
  }
  if (typeof keyGenerator !== 'function') throw new TypeError('A rate-limit key generator is required.');

  return async function redisRateLimit(req, res, next) {
    // Keep health checks available during dependency outages so orchestrators
    // can observe the degraded state and avoid routing user traffic to this API.
    if (req.path === '/health' || req.path === '/api/health' || req.path === '/api/v1/health') return next();
    try {
      const result = await credentialBroker.consumeRateLimit({
        scope,
        identifier: String(keyGenerator(req)),
        limit,
        windowMs
      });
      res.setHeader('RateLimit-Limit', String(result.limit));
      res.setHeader('RateLimit-Remaining', String(result.remaining));
      res.setHeader('RateLimit-Reset', String(Math.ceil(result.resetAfterMs / 1000)));
      if (!result.allowed) {
        res.setHeader('Retry-After', String(Math.max(1, Math.ceil(result.resetAfterMs / 1000))));
        return res.status(429).json({
          error: { code: 'RATE_LIMITED', message: 'Too many requests. Try again later.' },
          requestId: req.requestId
        });
      }
      return next();
    } catch {
      // Fail closed: a production API instance must not silently fall back to
      // process-local limits when the shared store is unavailable.
      return res.status(503).json({
        error: { code: 'RATE_LIMITER_UNAVAILABLE', message: 'Request protection is temporarily unavailable.' },
        requestId: req.requestId
      });
    }
  };
}
