import test from 'node:test';
import assert from 'node:assert/strict';
import { getDatabaseSslOptions, getMigrationDatabaseUrl } from '../src/db/connection-options.js';

test('database TLS options fail closed and honor the configured CA path', () => {
  const previousSsl = process.env.DATABASE_SSL;
  const previousCa = process.env.DATABASE_CA_CERT_PATH;
  try {
    delete process.env.DATABASE_SSL;
    delete process.env.DATABASE_CA_CERT_PATH;
    assert.equal(getDatabaseSslOptions(), undefined);

    process.env.DATABASE_SSL = 'true';
    assert.deepEqual(getDatabaseSslOptions(), { rejectUnauthorized: true });

    process.env.DATABASE_CA_CERT_PATH = './this-ca-file-must-not-exist.pem';
    assert.throws(
      () => getDatabaseSslOptions(),
      /CA certificate could not be read/
    );
  } finally {
    if (previousSsl === undefined) delete process.env.DATABASE_SSL;
    else process.env.DATABASE_SSL = previousSsl;
    if (previousCa === undefined) delete process.env.DATABASE_CA_CERT_PATH;
    else process.env.DATABASE_CA_CERT_PATH = previousCa;
  }
});

test('production migrations never fall back to the runtime database URL', () => {
  assert.equal(getMigrationDatabaseUrl({
    NODE_ENV: 'production',
    DATABASE_URL: 'postgres://runtime-role/db'
  }), '');
  assert.equal(getMigrationDatabaseUrl({
    NODE_ENV: 'production',
    DATABASE_URL: 'postgres://runtime-role/db',
    MIGRATION_DATABASE_URL: 'postgres://migration-role/db'
  }), 'postgres://migration-role/db');
  assert.equal(getMigrationDatabaseUrl({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres://local-role/db'
  }), 'postgres://local-role/db');
});
