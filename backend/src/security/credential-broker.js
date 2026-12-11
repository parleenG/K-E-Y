import { createClient } from 'redis';
import { createHash } from 'node:crypto';

const DEFAULT_TTL_SECONDS = 24 * 60 * 60;
const MIN_TTL_SECONDS = 60;
const MAX_TTL_SECONDS = 7 * 24 * 60 * 60;
const KEY_PREFIX = 'key:credential-session:v1';

export class CredentialBrokerConfigurationError extends Error {
  constructor(message = 'The ephemeral credential broker is unavailable or is not configured for volatile storage.') {
    super(message);
    this.name = 'CredentialBrokerConfigurationError';
    this.code = 'CREDENTIAL_BROKER_UNAVAILABLE';
    this.status = 503;
  }
}

function validateScope({ workspaceId, connectionId }) {
  if (typeof workspaceId !== 'string' || !/^[0-9a-f-]{36}$/i.test(workspaceId)
    || typeof connectionId !== 'string' || !/^[0-9a-f-]{36}$/i.test(connectionId)) {
    const error = new Error('A valid workspace and provider connection are required.');
    error.code = 'INVALID_CREDENTIAL_SCOPE';
    error.status = 400;
    throw error;
  }
}

function redisKey({ workspaceId, connectionId }) {
  validateScope({ workspaceId, connectionId });
  return KEY_PREFIX + ':' + workspaceId + ':' + connectionId;
}

function ttlSeconds(value = process.env.KEY_CREDENTIAL_SESSION_TTL_SECONDS) {
  const parsed = Number(value || DEFAULT_TTL_SECONDS);
  if (!Number.isInteger(parsed) || parsed < MIN_TTL_SECONDS || parsed > MAX_TTL_SECONDS) {
    throw new CredentialBrokerConfigurationError('KEY_CREDENTIAL_SESSION_TTL_SECONDS must be between 60 seconds and 7 days.');
  }
  return parsed;
}

export function createCredentialBroker({ client, ttl = DEFAULT_TTL_SECONDS, now = () => Date.now(), verifyVolatile = false } = {}) {
  if (!client) throw new TypeError('A Redis-compatible volatile client is required.');
  const sessionTtl = ttlSeconds(ttl);

  let readyPromise;
  let verifiedOnce = false;
  client.on?.('ready', () => { if (verifiedOnce) readyPromise = undefined; });
  async function ready() {
    if (!readyPromise) {
      readyPromise = (async () => {
        if (client.isOpen === false && typeof client.connect === 'function') await client.connect();
        if (verifyVolatile) await assertVolatileCredentialStore(client);
        if (typeof client.ping === 'function') await client.ping();
        verifiedOnce = true;
      })().catch((error) => { readyPromise = undefined; throw error; });
    }
    await readyPromise;
  }

  async function put(scope, secret) {
    if (typeof secret !== 'string' || !secret.trim() || Buffer.byteLength(secret, 'utf8') > 8192) {
      const error = new Error('Provider credential is invalid.');
      error.code = 'INVALID_CREDENTIAL';
      error.status = 400;
      throw error;
    }
    await ready();
    const key = redisKey(scope);
    await client.set(key, secret, { EX: sessionTtl });
    return { expiresAt: new Date(now() + sessionTtl * 1000).toISOString(), ttlSeconds: sessionTtl };
  }

  async function get(scope) {
    await ready();
    const key = redisKey(scope);
    let secret;
    if (typeof client.getEx === 'function') {
      secret = await client.getEx(key, { EX: sessionTtl });
    } else {
      secret = await client.get(key);
      if (secret != null) {
        const renewed = await client.expire(key, sessionTtl);
        if (!renewed) return null;
      }
    }
    if (secret == null) return null;
    return {
      secret,
      expiresAt: new Date(now() + sessionTtl * 1000).toISOString(),
      ttlSeconds: sessionTtl
    };
  }

  async function inspect(scope) {
    await ready();
    const key = redisKey(scope);
    const remaining = await client.ttl(key);
    if (!Number.isInteger(remaining) || remaining <= 0) return null;
    return {
      expiresAt: new Date(now() + remaining * 1000).toISOString(),
      ttlSeconds: remaining
    };
  }

  async function renew(scope) {
    const active = await get(scope);
    if (!active) return null;
    return { expiresAt: active.expiresAt, ttlSeconds: active.ttlSeconds };
  }

  async function remove(scope) {
    await ready();
    return client.del(redisKey(scope));
  }

  async function consumeRateLimit({ scope, identifier, limit, windowMs }) {
    if (typeof scope !== 'string' || !/^[a-z0-9:_-]{1,80}$/i.test(scope)
      || typeof identifier !== 'string' || !identifier || identifier.length > 512
      || !Number.isInteger(limit) || limit < 1 || limit > 100000
      || !Number.isInteger(windowMs) || windowMs < 1000 || windowMs > 86400000) {
      throw new TypeError('Invalid shared rate-limit parameters.');
    }
    await ready();
    const digest = createHash('sha256').update(identifier, 'utf8').digest('hex');
    const key = 'key:rate-limit:v1:' + scope + ':' + digest;
    const script = "local count=redis.call('INCR',KEYS[1]); if count==1 then redis.call('PEXPIRE',KEYS[1],ARGV[1]); end; return {count,redis.call('PTTL',KEYS[1])}";
    const result = await client.eval(script, { keys: [key], arguments: [String(windowMs)] });
    const count = Number(result?.[0]);
    const ttl = Number(result?.[1]);
    if (!Number.isSafeInteger(count) || count < 1 || !Number.isFinite(ttl) || ttl < 0) {
      throw new CredentialBrokerConfigurationError('The shared rate-limit store returned an invalid response.');
    }
    return { allowed: count <= limit, limit, remaining: Math.max(0, limit - count), resetAfterMs: ttl };
  }

  const health = async () => { await ready(); if (typeof client.ping === 'function') await client.ping(); };
  return Object.freeze({ put, get, inspect, renew, remove, consumeRateLimit, health, ttlSeconds: sessionTtl });
}

let environmentBroker;
let environmentClient;

export function getEnvironmentCredentialBroker() {
  if (environmentBroker) return environmentBroker;
  const url = process.env.KEY_CREDENTIAL_REDIS_URL;
  if (!url) {
    const unavailable = async () => { throw new CredentialBrokerConfigurationError('KEY_CREDENTIAL_REDIS_URL is required for shared ephemeral provider sessions.'); };
    return Object.freeze({ put: unavailable, get: unavailable, inspect: unavailable, renew: unavailable, remove: unavailable, health: unavailable, ttlSeconds: ttlSeconds() });
  }
  const parsed = new URL(url);
  const production = process.env.NODE_ENV === 'production';
  if (production && parsed.protocol !== 'rediss:') {
    throw new CredentialBrokerConfigurationError('Production credential broker connections must use TLS (rediss://).');
  }

  environmentClient = createClient({
    url,
    socket: { connectTimeout: 5000, reconnectStrategy: (retries) => Math.min(retries * 250, 3000) }
  });
  // Never log Redis command arguments or credential values.
  environmentClient.on('error', () => {
    process.stderr.write(JSON.stringify({ level: 'error', code: 'CREDENTIAL_BROKER_CONNECTION_ERROR' }) + '\\n');
  });

  const ttl = ttlSeconds();
  environmentBroker = createCredentialBroker({ client: environmentClient, ttl, verifyVolatile: true });
  return environmentBroker;
}

export async function assertVolatileCredentialStore(client) {
  try {
    const [save, appendonly, eviction, slowlog] = await Promise.all([
      client.configGet('save'),
      client.configGet('appendonly'),
      client.configGet('maxmemory-policy'),
      client.configGet('slowlog-log-slower-than')
    ]);
    const saveValue = save?.save ?? save?.SAVE ?? '';
    const appendOnlyValue = appendonly?.appendonly ?? appendonly?.APPENDONLY ?? '';
    const evictionPolicy = eviction?.['maxmemory-policy'] ?? eviction?.['MAXMEMORY-POLICY'] ?? '';
    const slowlogThreshold = slowlog?.['slowlog-log-slower-than'] ?? slowlog?.['SLOWLOG-LOG-SLOWER-THAN'] ?? '';
    if (String(saveValue).trim() !== '' || String(appendOnlyValue).toLowerCase() !== 'no') {
      throw new CredentialBrokerConfigurationError('Redis persistence must be disabled: configure save with an empty value and appendonly no before storing provider sessions.');
    }
    if (String(evictionPolicy).toLowerCase() !== 'noeviction') {
      throw new CredentialBrokerConfigurationError('Redis must use maxmemory-policy noeviction so credential sessions are not silently evicted.');
    }
    if (String(slowlogThreshold) !== '-1') {
      throw new CredentialBrokerConfigurationError('Redis slowlog must be disabled with slowlog-log-slower-than -1 so provider keys are not captured in command diagnostics.');
    }
  } catch (error) {
    if (error instanceof CredentialBrokerConfigurationError) throw error;
    throw new CredentialBrokerConfigurationError('Cannot verify Redis persistence, eviction and diagnostics settings. Grant CONFIG GET for save, appendonly, maxmemory-policy and slowlog-log-slower-than, or use a broker deployment that enforces volatile-only storage.');
  }
}

export async function closeEnvironmentCredentialBroker() {
  if (environmentClient?.isOpen) await environmentClient.quit();
  environmentClient = undefined;
  environmentBroker = undefined;
}
