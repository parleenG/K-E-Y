import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../');

export function getDatabaseSslOptions(env = process.env) {
  if (env.DATABASE_SSL !== 'true') return undefined;
  const configuredCaPath = env.DATABASE_CA_CERT_PATH;
  if (!configuredCaPath) return { rejectUnauthorized: true };
  let ca;
  try {
    ca = readFileSync(resolve(repositoryRoot, configuredCaPath), 'utf8');
  } catch {
    throw new Error('DATABASE_CA_CERT_PATH is configured but the CA certificate could not be read.');
  }
  if (!ca.includes('BEGIN CERTIFICATE')) {
    throw new Error('DATABASE_CA_CERT_PATH does not contain a PEM certificate.');
  }
  return { ca, rejectUnauthorized: true };
}

export function getMigrationDatabaseUrl(env = process.env) {
  if (typeof env.MIGRATION_DATABASE_URL === 'string' && env.MIGRATION_DATABASE_URL.trim()) {
    return env.MIGRATION_DATABASE_URL;
  }
  if (env.NODE_ENV === 'production') return '';
  return typeof env.DATABASE_URL === 'string' ? env.DATABASE_URL : '';
}
