import '../src/config/env.js';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { chmodSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { getDatabaseSslOptions } from '../src/db/connection-options.js';

const { Client } = pg;
const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../');
const envPath = join(repositoryRoot, '.env');
const migrationUrl = process.env.MIGRATION_DATABASE_URL;

if (!migrationUrl) {
  throw new Error('MIGRATION_DATABASE_URL is required to provision database roles.');
}

const client = new Client({
  connectionString: migrationUrl,
  ssl: getDatabaseSslOptions(),
  application_name: 'key-db-role-bootstrap'
});

const groups = ['key_app_runtime', 'key_worker'];
const logins = [
  { name: 'key_app_login', group: 'key_app_runtime', envKey: 'DATABASE_URL' },
  { name: 'key_worker_login', group: 'key_worker', envKey: 'KEY_WORKER_DATABASE_URL' }
];

function replaceEnvValue(contents, key, value) {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp('^' + escapedKey + '=.*$', 'm');
  const line = key + '=' + value;
  return pattern.test(contents)
    ? contents.replace(pattern, line)
    : contents.trimEnd() + '\n' + line + '\n';
}

async function ensureGroupRole(name) {
  const { rows } = await client.query(
    `SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls
     FROM pg_catalog.pg_roles WHERE rolname = $1`,
    [name]
  );

  if (rows.length === 0) {
    await client.query(
      `CREATE ROLE ${name} NOLOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`
    );
    return;
  }

  const role = rows[0];
  assert.equal(role.rolcanlogin, false, name + ' must be NOLOGIN');
  assert.equal(
    role.rolsuper || role.rolcreatedb || role.rolcreaterole || role.rolreplication || role.rolbypassrls,
    false,
    name + ' has unsafe role attributes; refusing to modify it'
  );
}

async function provisionLoginRole({ name, group }) {
  const password = randomBytes(32).toString('base64url');
  const { rows } = await client.query(
    'SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = $1',
    [name]
  );

  if (rows.length === 0) {
    const { rows: formatted } = await client.query(
      `SELECT format(
        'CREATE ROLE %I LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L',
        $1::text, $2::text
      ) AS sql`,
      [name, password]
    );
    await client.query(formatted[0].sql);
  } else {
    const { rows: existing } = await client.query(
      `SELECT rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls
       FROM pg_catalog.pg_roles WHERE rolname = $1`,
      [name]
    );
    const role = existing[0];
    assert.equal(
      role.rolsuper || role.rolcreatedb || role.rolcreaterole || role.rolreplication || role.rolbypassrls,
      false,
      name + ' has unsafe privileges; refusing to rotate its password'
    );
    const { rows: formatted } = await client.query(
      `SELECT format(
        'ALTER ROLE %I LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L',
        $1::text, $2::text
      ) AS sql`,
      [name, password]
    );
    await client.query(formatted[0].sql);
  }

  await client.query(`GRANT ${group} TO ${name}`);
  return password;
}

function buildConnectionUrl(baseUrl, username, password) {
  const url = new URL(baseUrl);
  url.username = username;
  url.password = password;
  return url.toString();
}

async function main() {
  await client.connect();
  await client.query('BEGIN');

  try {
    for (const group of groups) await ensureGroupRole(group);
    const credentials = {};
    for (const login of logins) {
      credentials[login.envKey] = buildConnectionUrl(
        migrationUrl,
        login.name,
        await provisionLoginRole(login)
      );
    }
    await client.query('COMMIT');

    let envContents = readFileSync(envPath, 'utf8');
    envContents = replaceEnvValue(envContents, 'MIGRATION_DATABASE_URL', migrationUrl);
    for (const [key, value] of Object.entries(credentials)) {
      envContents = replaceEnvValue(envContents, key, value);
    }

    const temporaryPath = envPath + '.tmp';
    writeFileSync(temporaryPath, envContents, { mode: 0o600 });
    chmodSync(temporaryPath, 0o600);
    renameSync(temporaryPath, envPath);
    chmodSync(envPath, 0o600);

    process.stdout.write('SUCCESS: Restricted API and worker database roles configured.\n');
    process.stdout.write('Migration credentials preserved. Passwords and connection strings were not displayed.\n');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    await client.end().catch(() => {});
  }
}

main().catch((error) => {
  console.error('Database role setup failed.', { code: error.code || 'CONFIGURATION_OR_PERMISSION_ERROR' });
  process.exitCode = 1;
});
