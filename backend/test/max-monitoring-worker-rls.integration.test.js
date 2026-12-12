import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';

const databaseUrl = process.env.DATABASE_URL;

test('MAX monitoring worker run metadata grants retain forced member-scoped RLS', { skip: !databaseUrl }, async () => {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
  try {
    const privileges = await pool.query(`
      SELECT
        has_table_privilege('key_worker', 'public.workspace_memberships', 'SELECT') AS memberships_select,
        has_table_privilege('key_worker', 'public.runs', 'SELECT') AS runs_select,
        has_table_privilege('key_worker', 'public.run_tasks', 'SELECT') AS tasks_select,
        (SELECT rolbypassrls FROM pg_roles WHERE rolname = 'key_worker') AS worker_bypasses_rls
    `);
    assert.deepEqual(privileges.rows[0], {
      memberships_select: true,
      runs_select: true,
      tasks_select: true,
      worker_bypasses_rls: false
    });

    const tables = await pool.query(`
      SELECT c.relname AS table_name, c.relrowsecurity, c.relforcerowsecurity
      FROM pg_class c
      WHERE c.oid = ANY(ARRAY[
        'public.workspace_memberships'::regclass,
        'public.runs'::regclass,
        'public.run_tasks'::regclass
      ])
    `);
    assert.equal(tables.rowCount, 3);
    for (const table of tables.rows) {
      assert.equal(table.relrowsecurity, true, table.table_name + ' must have RLS enabled');
      assert.equal(table.relforcerowsecurity, true, table.table_name + ' must force RLS');
    }

    const policies = await pool.query(`
      SELECT tablename, cmd, roles::text AS roles, qual, with_check
      FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename IN ('workspace_memberships', 'runs', 'run_tasks')
        AND ('key_worker' = ANY(roles) OR 'public' = ANY(roles))
    `);
    const membershipPolicy = policies.rows.find((policy) => policy.tablename === 'workspace_memberships' && policy.cmd === 'SELECT');
    assert.ok(membershipPolicy, 'worker must have a scoped membership SELECT policy');
    assert.match(membershipPolicy.qual, /key\.user_id/);
    assert.match(membershipPolicy.qual, /key\.workspace_id/);

    for (const tableName of ['runs', 'run_tasks']) {
      const policy = policies.rows.find((item) => item.tablename === tableName && (item.cmd === 'ALL' || item.cmd === 'SELECT'));
      assert.ok(policy, tableName + ' must have a worker SELECT policy');
      assert.match(policy.qual, /key\.user_id/);
      assert.match(policy.qual, /key\.workspace_id/);
      assert.match(policy.qual, /active/);
      assert.match(policy.with_check, /key\\.user_id/);
      assert.match(policy.with_check, /key\\.workspace_id/);
      assert.match(policy.with_check, /active/);
    }
  } finally {
    await pool.end();
  }
});
