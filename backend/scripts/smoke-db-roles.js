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
          has_table_privilege(current_user, 'public.max_monitoring_jobs', 'SELECT') AS can_read_all_monitoring_jobs,
          has_table_privilege(current_user, 'public.max_monitoring_jobs', 'UPDATE') AS can_update_all_monitoring_jobs,
          has_column_privilege(current_user, 'public.max_monitoring_jobs', 'id', 'SELECT') AS can_claim_job_id,
          has_column_privilege(current_user, 'public.max_monitoring_jobs', 'user_id', 'SELECT') AS can_claim_job_user,
          has_column_privilege(current_user, 'public.max_monitoring_jobs', 'workspace_id', 'SELECT') AS can_claim_job_workspace,
          has_column_privilege(current_user, 'public.max_monitoring_jobs', 'enabled', 'SELECT') AS can_select_job_enabled,
          has_column_privilege(current_user, 'public.max_monitoring_jobs', 'interval_seconds', 'SELECT') AS can_select_job_interval,
          has_column_privilege(current_user, 'public.max_monitoring_jobs', 'next_run_at', 'SELECT') AS can_select_job_next_run,
          has_column_privilege(current_user, 'public.max_monitoring_jobs', 'lease_until', 'SELECT') AS can_select_job_lease,
          has_column_privilege(current_user, 'public.max_monitoring_jobs', 'lease_token', 'SELECT') AS can_select_job_lease_token,
          has_column_privilege(current_user, 'public.max_monitoring_jobs', 'attempt_count', 'SELECT') AS can_select_job_attempt_count,
          has_column_privilege(current_user, 'public.max_monitoring_jobs', 'created_at', 'SELECT') AS can_select_job_created,
          has_column_privilege(current_user, 'public.max_monitoring_jobs', 'last_findings', 'SELECT') AS can_read_job_report,
          has_column_privilege(current_user, 'public.max_monitoring_jobs', 'last_findings', 'UPDATE') AS can_write_job_report,
          has_table_privilege(current_user, 'public.max_subscriptions', 'SELECT') AS can_read_max_subscription,
          has_table_privilege(current_user, 'public.provider_usage_events', 'SELECT') AS can_read_usage_events,
          has_table_privilege(current_user, 'public.max_workspace_indexes', 'SELECT') AS can_read_workspace_index,
          has_table_privilege(current_user, 'public.max_workspace_indexes', 'INSERT') AS can_write_workspace_index,
          has_table_privilege(current_user, 'public.max_workspace_indexes', 'UPDATE') AS can_update_workspace_index,
          has_table_privilege(current_user, 'public.provider_usage_events', 'INSERT') AS can_write_usage_events,
          has_table_privilege(current_user, 'public.provider_usage_events', 'UPDATE') AS can_update_usage_events,
          has_table_privilege(current_user, 'public.workspace_memberships', 'SELECT') AS can_read_membership,
          has_table_privilege(current_user, 'public.projects', 'SELECT') AS can_read_projects,
          has_table_privilege(current_user, 'public.agents', 'SELECT') AS can_read_agents,
          has_table_privilege(current_user, 'public.runs', 'SELECT') AS can_read_runs,
          has_table_privilege(current_user, 'public.run_tasks', 'SELECT') AS can_read_tasks,
          has_table_privilege(current_user, 'public.build_artifacts', 'SELECT') AS can_read_builds,
          has_table_privilege(current_user, 'public.chat_sessions', 'SELECT') AS can_read_chat_references,
          has_table_privilege(current_user, 'public.run_events', 'SELECT') AS can_read_events,
          has_table_privilege(current_user, 'public.users', 'SELECT') AS can_read_users,
          has_table_privilege(current_user, 'public.schema_migrations', 'SELECT') AS can_read_migration_ledger
      `);
      const permissions = access.rows[0];
      assert.equal(permissions.active_role, 'key_worker', 'Worker must assume its restricted group role');
      assert.equal(permissions.can_claim_queue, true, 'Worker must claim queued runs');
      assert.equal(permissions.can_lease_queue, true, 'Worker must lease queued runs');
      assert.equal(permissions.can_read_provider_connections, true, 'Worker must read provider connection metadata; credentials remain in the credential broker');
      assert.equal(permissions.can_read_all_monitoring_jobs, false, 'Worker must not have table-wide SELECT on monitoring jobs');
      assert.equal(permissions.can_update_all_monitoring_jobs, false, 'Worker must not have table-wide UPDATE on monitoring jobs');
      assert.equal(permissions.can_claim_job_id && permissions.can_claim_job_user && permissions.can_claim_job_workspace, true, 'Worker must read only the queue identity fields it needs');
      for (const key of ['can_select_job_enabled','can_select_job_interval','can_select_job_next_run','can_select_job_lease','can_select_job_lease_token','can_select_job_attempt_count','can_select_job_created']) {
        assert.equal(permissions[key], true, 'Worker must read queue column ' + key);
      }
      assert.equal(permissions.can_read_job_report, false, 'Worker must not read stored monitoring reports across workspaces');
      assert.equal(permissions.can_write_job_report, true, 'Worker must update the report payload');
      assert.equal(permissions.can_read_max_subscription, true, 'Worker must verify MAX Pro entitlement');
      assert.equal(permissions.can_read_usage_events, true, 'Worker must read workspace-scoped provider usage signals');
      assert.equal(permissions.can_read_workspace_index, true, 'Worker must read the member-scoped index row');
      assert.equal(permissions.can_write_workspace_index && permissions.can_update_workspace_index, true, 'Worker must persist the member-scoped index');
      assert.equal(permissions.can_write_usage_events && permissions.can_update_usage_events, true, 'Worker usage ledger grants must remain available');
      const queueProjection = await workerClient.query('SELECT id,user_id,workspace_id,interval_seconds FROM public.max_monitoring_jobs WHERE false FOR UPDATE');
      assert.equal(queueProjection.rowCount, 0, 'Worker must be able to claim only the operational queue projection');

      const optionalReportColumns = await workerClient.query(`
        SELECT a.attname AS column_name
        FROM pg_catalog.pg_attribute a
        WHERE a.attrelid='public.max_monitoring_jobs'::regclass
          AND a.attnum > 0 AND NOT a.attisdropped
          AND a.attname = ANY($1::text[])
      `, [['last_findings_hash','notifications_enabled','acknowledged_report_hash','acknowledged_at']]);
      const availableReportColumns = new Set(optionalReportColumns.rows.map((row) => row.column_name));
      assert.ok(availableReportColumns.size === 0 || availableReportColumns.size === 4, 'MAX alert migration must add its report and preference columns atomically');
      if (availableReportColumns.size === 4) {
        const reportColumnAccess = await workerClient.query(`
          SELECT
            has_column_privilege(current_user, 'public.max_monitoring_jobs', 'last_findings_hash', 'UPDATE') AS can_write_report_hash,
            has_column_privilege(current_user, 'public.max_monitoring_jobs', 'last_findings_hash', 'SELECT') AS can_read_report_hash,
            has_column_privilege(current_user, 'public.max_monitoring_jobs', 'notifications_enabled', 'SELECT') AS can_read_alert_preferences,
            has_column_privilege(current_user, 'public.max_monitoring_jobs', 'acknowledged_report_hash', 'SELECT') AS can_read_acknowledgement,
            has_column_privilege(current_user, 'public.max_monitoring_jobs', 'acknowledged_at', 'SELECT') AS can_read_acknowledged_at,
            has_column_privilege(current_user, 'public.max_monitoring_jobs', 'notifications_enabled', 'UPDATE') AS can_update_alert_preferences,
            has_column_privilege(current_user, 'public.max_monitoring_jobs', 'acknowledged_report_hash', 'UPDATE') AS can_update_acknowledgement,
            has_column_privilege(current_user, 'public.max_monitoring_jobs', 'acknowledged_at', 'UPDATE') AS can_update_acknowledged_at
        `);
        assert.equal(reportColumnAccess.rows[0].can_write_report_hash, true, 'Worker must update the report fingerprint');
        assert.equal(reportColumnAccess.rows[0].can_read_report_hash, false, 'Worker must not read report fingerprints');
        assert.equal(reportColumnAccess.rows[0].can_read_alert_preferences, false, 'Worker must not read member alert preferences');
        assert.equal(reportColumnAccess.rows[0].can_read_acknowledgement, false, 'Worker must not read member acknowledgements');
        assert.equal(reportColumnAccess.rows[0].can_read_acknowledged_at, false, 'Worker must not read acknowledgement timestamps');
        assert.equal(reportColumnAccess.rows[0].can_update_alert_preferences, false, 'Worker must not change member alert preferences');
        assert.equal(reportColumnAccess.rows[0].can_update_acknowledgement, false, 'Worker must not acknowledge reports');
        assert.equal(reportColumnAccess.rows[0].can_update_acknowledged_at, false, 'Worker must not change acknowledgement timestamps');
      }

      for (const key of ['can_read_membership','can_read_projects','can_read_agents','can_read_runs','can_read_tasks','can_read_builds','can_read_chat_references','can_read_events']) {
        assert.equal(permissions[key], true, 'Worker must have SELECT on metadata source ' + key);
      }
      assert.equal(permissions.can_read_users, false, 'Worker must not read user accounts');
      assert.equal(permissions.can_read_migration_ledger, false, 'Worker must not read the migration ledger');

      const rls = await workerClient.query(`
        SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity
        FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public'
          AND c.relname = ANY($1::text[])
      `, [['workspace_memberships','projects','agents','runs','run_tasks','build_artifacts','chat_sessions','run_events','provider_connections','provider_usage_events','max_subscriptions','max_workspace_indexes','max_monitoring_jobs']]);
      assert.equal(rls.rowCount, 13, 'All MAX worker data and queue tables must exist');
      for (const table of rls.rows) {
        assert.equal(table.relrowsecurity, true, table.relname + ' must have RLS enabled');
        assert.equal(table.relforcerowsecurity, true, table.relname + ' must force RLS');
      }

      const membershipPolicy = await workerClient.query(`
        SELECT policyname,roles::text AS roles,qual
        FROM pg_catalog.pg_policies
        WHERE schemaname='public' AND tablename='workspace_memberships'
          AND policyname='memberships_select_worker_self'
      `);
      assert.equal(membershipPolicy.rowCount, 1, 'Worker must have a dedicated self-membership policy');
      assert.match(membershipPolicy.rows[0].roles, /key_worker/);
      assert.match(membershipPolicy.rows[0].qual, /user_id/);
      assert.match(membershipPolicy.rows[0].qual, /workspace_id/);
      assert.match(membershipPolicy.rows[0].qual, /active/);
      const visibleWithoutContext = await workerClient.query('SELECT count(*)::int AS count FROM public.workspace_memberships');
      assert.equal(visibleWithoutContext.rows[0].count, 0, 'Worker must see no membership rows without scoped transaction context');
      for (const table of ['max_subscriptions','max_workspace_indexes','provider_usage_events']) {
        const result = await workerClient.query('SELECT count(*)::int AS count FROM public.' + table);
        assert.equal(result.rows[0].count, 0, 'Worker must see no ' + table + ' rows without scoped transaction context');
      }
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
