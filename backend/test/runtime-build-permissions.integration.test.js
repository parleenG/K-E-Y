import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';

const databaseUrl = process.env.DATABASE_URL;

test('key_app_runtime has the exact My Builds privileges behind forced RLS', { skip: !databaseUrl }, async () => {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
  try {
    const result = await pool.query(`
      SELECT
        has_table_privilege('key_app_runtime', 'public.build_artifacts', 'SELECT') AS artifacts_select,
        has_table_privilege('key_app_runtime', 'public.build_artifacts', 'INSERT') AS artifacts_insert,
        has_table_privilege('key_app_runtime', 'public.build_artifacts', 'UPDATE') AS artifacts_update,
        has_table_privilege('key_app_runtime', 'public.build_artifacts', 'DELETE') AS artifacts_delete,
        has_table_privilege('key_app_runtime', 'public.build_artifact_versions', 'SELECT') AS versions_select,
        has_table_privilege('key_app_runtime', 'public.build_artifact_versions', 'INSERT') AS versions_insert,
        has_table_privilege('key_app_runtime', 'public.build_artifact_versions', 'UPDATE') AS versions_update,
        has_table_privilege('key_app_runtime', 'public.build_artifact_versions', 'DELETE') AS versions_delete,
        (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='public.build_artifacts'::regclass) AS artifacts_forced_rls,
        (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='public.build_artifact_versions'::regclass) AS versions_forced_rls
    `);
    const row = result.rows[0];
    assert.equal(row.artifacts_select, true);
    assert.equal(row.artifacts_insert, true);
    assert.equal(row.artifacts_update, true);
    assert.equal(row.artifacts_delete, false);
    assert.equal(row.versions_select, true);
    assert.equal(row.versions_insert, true);
    assert.equal(row.versions_update, false);
    assert.equal(row.versions_delete, false);
    assert.equal(row.artifacts_forced_rls, true);
    assert.equal(row.versions_forced_rls, true);
  } finally {
    await pool.end();
  }
});
