export function normalizeOrigin(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    return new URL(value.trim()).origin;
  } catch {
    return null;
  }
}

export function createAllowedOrigins(configuredOrigins = '', production = false) {
  const configured = Array.isArray(configuredOrigins)
    ? configuredOrigins
    : String(configuredOrigins || '').split(',');
  const values = production ? configured : [...configured, 'http://localhost:5173', 'http://127.0.0.1:5173'];
  return new Set(values.map(normalizeOrigin).filter(Boolean));
}

export function isAllowedOrigin(origin, allowedOrigins, production = false) {
  if (!origin) return !production;
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;
  if (allowedOrigins instanceof Set && allowedOrigins.has(normalized)) return true;
  return !production && /^http:\/\/(localhost|127\.0\.0\.1):5173$/.test(normalized);
}
