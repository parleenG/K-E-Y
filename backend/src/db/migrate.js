import '../config/env.js';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { getDatabaseSslOptions, getMigrationDatabaseUrl } from './connection-options.js';

const { Client } = pg;
const here = dirname(fileURLToPath(import.meta.url));
const migrationsDirectory = join(here, 'migrations');
const databaseUrl = getMigrationDatabaseUrl();

if (!databaseUrl) {
  console.error('Database migration stopped: MIGRATION_DATABASE_URL is required in production (DATABASE_URL is allowed only outside production).');
  process.exitCode = 1;
} else if (process.env.NODE_ENV === 'production' && process.env.DATABASE_SSL !== 'true') {
  console.error('Database migration stopped: set DATABASE_SSL=true in production.');
  process.exitCode = 1;
} else {
  const client = new Client({
    connectionString: databaseUrl,
    ssl: getDatabaseSslOptions(),
    application_name: 'key-migrations'
  });

  let lockAcquired = false;
  try {
    await client.connect();
    await client.query('SELECT pg_advisory_lock($1)', [74120519]);
    lockAcquired = true;
    await client.query('CREATE TABLE IF NOT EXISTS public.schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const files = (await readdir(migrationsDirectory))
      .filter((name) => /^\d+_[a-z0-9_-]+\.sql$/.test(name))
      .sort();

    for (const file of files) {
      const alreadyApplied = await client.query('SELECT 1 FROM public.schema_migrations WHERE version = $1', [file]);
      if (alreadyApplied.rowCount > 0) continue;
      const sql = await readFile(join(migrationsDirectory, file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        // A migration may seed the ledger itself when reconciling a pre-existing database.
        // Keep the runner idempotent if that version row was inserted by the migration SQL.
        await client.query('INSERT INTO public.schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING', [file]);
        await client.query('COMMIT');
        process.stdout.write('Applied migration: ' + file + '\n');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }
  } catch (error) {
    console.error('Database migration failed.', { code: error.code || 'UNKNOWN' });
    process.exitCode = 1;
  } finally {
    if (lockAcquired) {
      try { await client.query('SELECT pg_advisory_unlock($1)', [74120519]); } catch {}
    }
    await client.end().catch(() => {});
  }
}
