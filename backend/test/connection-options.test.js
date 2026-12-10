import test from 'node:test';
import assert from 'node:assert/strict';
import { getDatabaseSslOptions } from '../src/db/connection-options.js';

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
