import '../src/config/env.js';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { accessSync, chmodSync, constants, existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { getDatabaseSslOptions } from '../src/db/connection-options.js';

const { Client } = pg;
const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../');
const envPath = join(repositoryRoot, '.env');
const temporaryPath = envPath + '.tmp';
const migrationUrl = process.env.MIGRATION_DATABASE_URL;
const rotateCredentials = process.argv.includes('--rotate-credentials');

if (!migrationUrl) {
  throw new Error('MIGRATION_DATABASE_URL is required to provision database roles.');
}

let envContents = existsSync(envPath) ? readFileSync(envPath, 'utf8') : '';
try {
  accessSync(repositoryRoot, constants.W_OK);
  if (existsSync(envPath)) accessSync(envPath, constants.W_OK);
} catch {
  throw new Error('The repository directory and .env file must be writable before database roles are changed.');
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
  const lines = contents.split('\\n');
  const index = lines.findIndex((line) => line.startsWith(key + '='));
  const nextLine = key + '=' + value;
  if (index >= 0) {
    lines[index] = nextLine;
    return lines.join('\\n');
  }
  const prefix = contents && !contents.endsWith('\\n') ? contents + '\\n' : contents;
  return prefix + nextLine + '\\n';
}
async function ensureGroupRole(name) {
  const { rows } = await client.query(
    'SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls FROM pg_catalog.pg_roles WHERE rolname = $1',
    [name]
  );

  if (rows.length === 0) {
    await client.query('CREATE ROLE ' + name + ' NOLOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS');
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

function existingLoginUrl({ name, envKey }) {
  const value = process.env[envKey];
  assert.equal(
    typeof value === 'string' && value.length > 0,
    true,
    envKey + ' is missing for an existing login role. Pass --rotate-credentials only when an intentional password rotation is required.'
  );
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(envKey + ' must be a valid PostgreSQL connection URL.');
  }
  assert.equal(url.username, name, envKey + ' must authenticate as ' + name + '.');
  assert.equal(url.password.length > 0, true, envKey + ' must contain the existing login password.');
  return value;
}

async function provisionLoginRole({ name, group, envKey }) {
  const { rows } = await client.query(
    'SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls FROM pg_catalog.pg_roles WHERE rolname = $1',
    [name]
  );

  let connectionUrl;
  if (rows.length === 0) {
    const password = randomBytes(32).toString('base64url');
    const { rows: formatted } = await client.query(
      `SELECT format(
        'CREATE ROLE %I LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L',
        $1::text, $2::text
      ) AS sql`,
      [name, password]
    );
    await client.query(formatted[0].sql);
    connectionUrl = buildConnectionUrl(migrationUrl, name, password);
  } else {
    const role = rows[0];
    assert.equal(role.rolcanlogin, true, name + ' must be a LOGIN role.');
    assert.equal(
      role.rolsuper || role.rolcreatedb || role.rolcreaterole || role.rolreplication || role.rolbypassrls,
      false,
      name + ' has unsafe privileges; refusing to modify it'
    );

    if (rotateCredentials) {
      const password = randomBytes(32).toString('base64url');
      const { rows: formatted } = await client.query(
        `SELECT format(
          'ALTER ROLE %I LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L',
          $1::text, $2::text
        ) AS sql`,
        [name, password]
      );
      await client.query(formatted[0].sql);
      connectionUrl = buildConnectionUrl(migrationUrl, name, password);
    } else {
      connectionUrl = existingLoginUrl({ name, envKey });
    }
  }

  await client.query('GRANT ' + group + ' TO ' + name);
  return connectionUrl;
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
  let committed = false;

  try {
    for (const group of groups) await ensureGroupRole(group);
    const credentials = {};
    for (const login of logins) {
      credentials[login.envKey] = await provisionLoginRole(login);
    }

    envContents = replaceEnvValue(envContents, 'MIGRATION_DATABASE_URL', migrationUrl);
    for (const [key, value] of Object.entries(credentials)) {
      envContents = replaceEnvValue(envContents, key, value);
    }

    writeFileSync(temporaryPath, envContents, { mode: 0o600 });
    chmodSync(temporaryPath, 0o600);
    await client.query('COMMIT');
    committed = true;

    renameSync(temporaryPath, envPath);
    chmodSync(envPath, 0o600);

    process.stdout.write('SUCCESS: Restricted API and worker database roles configured.\n');
    process.stdout.write(rotateCredentials
      ? 'Login credentials were explicitly rotated and saved to .env. Keep running services in sync.\n'
      : 'Existing login credentials were preserved; no password rotation was performed.\n');
    process.stdout.write('Passwords and connection strings were not displayed.\n');
  } catch (error) {
    if (!committed) {
      try { unlinkSync(temporaryPath); } catch {}
    } else if (existsSync(temporaryPath)) {
      process.stderr.write('Database roles were committed, but the .env replacement did not finish. The restricted temporary credential file remains at .env.tmp.\n');
    }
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
, 'm');
  const line = key + '=' + value;
  return pattern.test(contents)
    ? contents.replace(pattern, line)
    : contents.trimEnd() + '\n' + line + '\n';
}

async function ensureGroupRole(name) {
  const { rows } = await client.query(
    'SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls FROM pg_catalog.pg_roles WHERE rolname = $1',
    [name]
  );

  if (rows.length === 0) {
    await client.query('CREATE ROLE ' + name + ' NOLOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS');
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

function existingLoginUrl({ name, envKey }) {
  const value = process.env[envKey];
  assert.equal(
    typeof value === 'string' && value.length > 0,
    true,
    envKey + ' is missing for an existing login role. Pass --rotate-credentials only when an intentional password rotation is required.'
  );
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(envKey + ' must be a valid PostgreSQL connection URL.');
  }
  assert.equal(url.username, name, envKey + ' must authenticate as ' + name + '.');
  assert.equal(url.password.length > 0, true, envKey + ' must contain the existing login password.');
  return value;
}

async function provisionLoginRole({ name, group, envKey }) {
  const { rows } = await client.query(
    'SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls FROM pg_catalog.pg_roles WHERE rolname = $1',
    [name]
  );

  let connectionUrl;
  if (rows.length === 0) {
    const password = randomBytes(32).toString('base64url');
    const { rows: formatted } = await client.query(
      `SELECT format(
        'CREATE ROLE %I LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L',
        $1::text, $2::text
      ) AS sql`,
      [name, password]
    );
    await client.query(formatted[0].sql);
    connectionUrl = buildConnectionUrl(migrationUrl, name, password);
  } else {
    const role = rows[0];
    assert.equal(role.rolcanlogin, true, name + ' must be a LOGIN role.');
    assert.equal(
      role.rolsuper || role.rolcreatedb || role.rolcreaterole || role.rolreplication || role.rolbypassrls,
      false,
      name + ' has unsafe privileges; refusing to modify it'
    );

    if (rotateCredentials) {
      const password = randomBytes(32).toString('base64url');
      const { rows: formatted } = await client.query(
        `SELECT format(
          'ALTER ROLE %I LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L',
          $1::text, $2::text
        ) AS sql`,
        [name, password]
      );
      await client.query(formatted[0].sql);
      connectionUrl = buildConnectionUrl(migrationUrl, name, password);
    } else {
      connectionUrl = existingLoginUrl({ name, envKey });
    }
  }

  await client.query('GRANT ' + group + ' TO ' + name);
  return connectionUrl;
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
      credentials[login.envKey] = await provisionLoginRole(login);
    }

    envContents = replaceEnvValue(envContents, 'MIGRATION_DATABASE_URL', migrationUrl);
    for (const [key, value] of Object.entries(credentials)) {
      envContents = replaceEnvValue(envContents, key, value);
    }

    writeFileSync(temporaryPath, envContents, { mode: 0o600 });
    chmodSync(temporaryPath, 0o600);
    await client.query('COMMIT');

    renameSync(temporaryPath, envPath);
    chmodSync(envPath, 0o600);

    process.stdout.write('SUCCESS: Restricted API and worker database roles configured.\n');
    process.stdout.write(rotateCredentials
      ? 'Login credentials were explicitly rotated and saved to .env. Keep running services in sync.\n'
      : 'Existing login credentials were preserved; no password rotation was performed.\n');
    process.stdout.write('Passwords and connection strings were not displayed.\n');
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
