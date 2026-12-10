import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../');

export function getRepositoryRoot() {
  return repositoryRoot;
}

export function getDatabaseSslOptions() {
  if (process.env.DATABASE_SSL !== 'true') return undefined;
  const configuredCaPath = process.env.DATABASE_CA_CERT_PATH;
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
