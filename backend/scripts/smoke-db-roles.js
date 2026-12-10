import '../src/config/env.js';
import assert from 'node:assert/strict';
import pg from 'pg';
import { getDatabaseSslOptions } from '../src/db/connection-options.js';

const { Pool } = pg;
const appUrl = process.env.DATABASE_URL;
const workerUrl = process.env.KEY_WORKER_DATABASE_URL;

if (!appUrl || !workerUrl) {
  console.error('Database role smoke test requires DATABASE_URL and KEY_WORKER_DATABASE_URL. Run setup-db-roles.js first.');
  process.exitCode = 1;
} else {
  const options = {
    ssl: getDatabaseSslOptions(),
    max: 1,
    connectionTimeoutMillis: 5000,
    application_name: 'key-db-role-smoke-test'
  };
  const appPool = new Pool({ ...options, connectionString: appUrl });
  const workerPool = new Pool({ ...options, connectionString: workerUrl });

  try {
    const appClient = await appPool.connect();
    try {
      const result = await appClient.query(`
        SELECT
          session_user::text AS login_role,
          pg_has_role(session_user, 'key_app_runtime'::name, 'MEMBER') AS runtime_member,
          role.rolcanlogin,
          role.rolsuper,
          role.rolcreatedb,
          role.rolcreaterole,
          role.rolbypassrls,
          has_table_privilege(session_user, 'public.users', 'SELECT') AS can_read_users,
          has_table_privilege(session_user, 'public.provider_connections', 'SELECT') AS can_read_provider_connections,
          has_table_privilege(session_user, 'public.run_queue', 'INSERT') AS can_enqueue_runs,
          has_table_privilege(session_user, 'public.run_queue', 'SELECT') AS can_read_queue,
          has_table_privilege(session_user, 'public.schema_migrations', 'SELECT') AS can_read_migration_ledger
        FROM pg_catalog.pg_roles AS role
        WHERE role.rolname = session_user
      `);
      assert.equal(result.rowCount, 1, 'API database login must exist');
      const row = result.rows[0];
      assert.equal(row.login_role, 'key_app_login', 'DATABASE_URL must use key_app_login');
      assert.equal(row.runtime_member, true, 'API login must inherit key_app_runtime');
      assert.equal(row.rolcanlogin, true, 'API login must be able to connect');
      assert.equal(row.rolsuper || row.rolcreatedb || row.rolcreaterole || row.rolbypassrls, false, 'API login must remain restricted');
      assert.equal(row.can_read_users, true, 'API login must read its account row');
      assert.equal(row.can_read_provider_connections, true, 'API login must read provider connections');
      assert.equal(row.can_enqueue_runs, true, 'API login must enqueue runs');
      assert.equal(row.can_read_queue, false, 'API login must not read the worker queue');
      assert.equal(row.can_read_migration_ledger, false, 'API login must not read the migration ledger');
      process.stdout.write('PASS: API login is restricted and has only its expected application access.\n');
    } finally {
      appClient.release();
    }

    const workerClient = await workerPool.connect();
    try {
      const identity = await workerClient.query(`
        SELECT
          session_user::text AS login_role,
          pg_has_role(session_user, 'key_worker'::name, 'MEMBER') AS worker_member,
          role.rolcanlogin,
          role.rolsuper,
          role.rolcreatedb,
          role.rolcreaterole,
          role.rolbypassrls
        FROM pg_catalog.pg_roles AS role
        WHERE role.rolname = session_user
      `);
      assert.equal(identity.rowCount, 1, 'Worker database login must exist');
      const row = identity.rows[0];
      assert.equal(row.login_role, 'key_worker_login', 'KEY_WORKER_DATABASE_URL must use key_worker_login');
      assert.equal(row.worker_member, true, 'Worker login must inherit key_worker');
      assert.equal(row.rolcanlogin, true, 'Worker login must be able to connect');
      assert.equal(row.rolsuper || row.rolcreatedb || row.rolcreaterole || row.rolbypassrls, false, 'Worker login must remain restricted');

      await workerClient.query('SET ROLE key_worker');
      const access = await workerClient.query(`
        SELECT
          current_user::text AS active_role,
          has_table_privilege(current_user, 'public.run_queue', 'SELECT') AS can_claim_queue,
          has_table_privilege(current_user, 'public.run_queue', 'UPDATE') AS can_lease_queue,
          has_table_privilege(current_user, 'public.provider_connections', 'SELECT') AS can_read_provider_connections,
          has_table_privilege(current_user, 'public.users', 'SELECT') AS can_read_users,
          has_table_privilege(current_user, 'public.schema_migrations', 'SELECT') AS can_read_migration_ledger
      `);
      const permissions = access.rows[0];
      assert.equal(permissions.active_role, 'key_worker', 'Worker must assume its restricted group role');
      assert.equal(permissions.can_claim_queue, true, 'Worker must claim queued runs');
      assert.equal(permissions.can_lease_queue, true, 'Worker must lease queued runs');
      assert.equal(permissions.can_read_provider_connections, true, 'Worker must read assigned provider credentials');
      assert.equal(permissions.can_read_users, false, 'Worker must not read user accounts');
      assert.equal(permissions.can_read_migration_ledger, false, 'Worker must not read the migration ledger');
      process.stdout.write('PASS: Worker login assumes key_worker and has only its expected execution access.\n');
    } finally {
      workerClient.release();
    }
  } catch (error) {
    console.error('Database role smoke test failed.', { code: error.code || 'UNKNOWN' });
    process.exitCode = 1;
  } finally {
    await Promise.all([appPool.end(), workerPool.end()]);
  }
}
