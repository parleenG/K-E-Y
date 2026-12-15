const DEFAULT_DEV_ORIGIN = 'http://localhost:5173';

export function createAllowedOrigins(webOrigin = DEFAULT_DEV_ORIGIN, production = false) {
  const origins = new Set();
  const configured = typeof webOrigin === 'string' ? webOrigin.split(',') : [];

  for (const candidate of configured) {
    const value = candidate.trim();
    if (!value) continue;
    try {
      const parsed = new URL(value);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        origins.add(parsed.origin);
      }
    } catch {
      // Ignore malformed configuration rather than widening the allowlist.
    }
  }

  if (!production && origins.size === 0) origins.add(DEFAULT_DEV_ORIGIN);
  return origins;
}

export function isAllowedOrigin(origin, allowedOrigins, production = false) {
  if (typeof origin !== 'string' || !origin.trim()) return !production;
  if (origin === 'null' || !(allowedOrigins instanceof Set)) return false;

  try {
    const parsed = new URL(origin);
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:')
      && parsed.origin === origin
      && allowedOrigins.has(parsed.origin);
  } catch {
    return false;
  }
}
